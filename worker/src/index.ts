import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isWeakSecret } from '@thormail/shared/secret-strength';
import { QueueActivity } from '@thormail/shared/activity';
import { AdapterRegistry } from '@thormail/shared/adapters/registry';
import { createCredentialsCipher } from '@thormail/shared/credentials';
import { createLogger } from '@thormail/shared/logger';
import { AdapterDirectory } from './adapters/directory.ts';
import { QuotaCounter } from './adapters/quota.ts';
import { readConfig } from './config.ts';
import { openDatabase } from './database.ts';
import { Delivery } from './delivery/delivery.ts';
import { JobLog } from './delivery/job-log.ts';
import { JobQueue } from './delivery/queue.ts';
import { SuppressionFilter } from './delivery/suppression.ts';
import { touch } from './node/alive-file.ts';
import { Heartbeat } from './node/heartbeat.ts';
import { resolveWorkerId } from './node/identity.ts';
import { StatusDispatcher } from './webhooks/dispatcher.ts';
import { postToPublic } from './webhooks/public-request.ts';
import { StatusEventStore } from './webhooks/status-events.ts';
import { Worker } from './worker.ts';

const ADAPTER_SYNC_INTERVAL_MS = 5 * 60_000;
const QUOTA_SAVE_INTERVAL_MS = 5_000;
/** Less than the 40 seconds that Docker waits, and more than the limit of one send. */
const MAX_SHUTDOWN_MS = 35_000;
/** A message uses a connection for a few milliseconds and then waits for the provider, so many messages can share them. */
const MAX_DELIVERY_CONNECTIONS = 10;
/** Connections besides the ones used to send: heartbeat, history, adapters and status webhooks. */
const EXTRA_CONNECTIONS = 4;
/** An application only has to say that it got the events. */
const STATUS_WEBHOOK_TIMEOUT_MS = 5_000;

async function main(): Promise<void> {
    const envFile = fileURLToPath(new URL('../.env', import.meta.url));
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    const config = readConfig(process.env, process.argv.slice(2));
    const logger = createLogger({ service: 'worker', level: config.logLevel });
    const workerId = resolveWorkerId(config.workerId);

    let worker: Worker | undefined;
    let statuses: StatusDispatcher | undefined;
    const shutDown = (reason: string, exitCode = 0) => {
        logger.info('Stopping', { reason });
        process.exitCode = exitCode;
        if (!worker) process.exit();
        worker.stop();
        statuses?.stop();
        setTimeout(() => {
            logger.warn('Stopped before finishing. The backend will return the jobs to the queue');
            process.exit();
        }, MAX_SHUTDOWN_MS).unref();
    };
    process.once('SIGTERM', () => shutDown('SIGTERM'));
    process.once('SIGINT', () => shutDown('SIGINT'));

    const database = openDatabase(config.database, {
        poolSize: Math.min(config.concurrency, MAX_DELIVERY_CONNECTIONS) + EXTRA_CONNECTIONS,
        logger,
        onLost: () => shutDown('The database connection was lost', 1)
    });
    const { pool, signals } = database;

    const registry = new AdapterRegistry({
        database: pool, logger, folder: config.extensionsFolder, npmRegistry: config.npmRegistry
    });
    const directory = new AdapterDirectory({ pool, logger, registry, cipher: createCredentialsCipher(config.encryptionKey) });

    const quota = new QuotaCounter({ pool, logger });
    const log = new JobLog({ pool, logger, activity: new QueueActivity({ database: pool, logger }), workerName: config.workerName });
    const queue = new JobQueue(pool);
    const heartbeat = new Heartbeat({
        pool, logger, workerId, workerName: config.workerName, concurrency: config.concurrency,
        adapterStats: () => ({ active_workspaces: directory.workspaceCount, paused_adapters: directory.pausedCount }),
        ...config.aliveFile !== undefined && { onSaved: touch(config.aliveFile) }
    });
    const delivery = new Delivery({ queue, directory, quota, log, logger, maxAttempts: config.maxAttempts });
    worker = new Worker({
        queue, suppression: new SuppressionFilter({ pool, log }), directory, delivery, heartbeat, logger, batchSize: config.batchSize, concurrency: config.concurrency
    });

    statuses = new StatusDispatcher({
        store: new StatusEventStore(pool), post: (url, content) => postToPublic(url, content, { timeoutMs: STATUS_WEBHOOK_TIMEOUT_MS }), logger
    });

    const syncAdapters = async () => {
        try {
            await registry.sync();
            directory.refreshAll();
        } catch (error) {
            logger.error('Adapters not checked', { error });
        }
    };
    signals.on('adapter_sync', () => void syncAdapters());
    signals.on('config_update_signal', ({ workspace_id: id, settings_changed: changed }) =>
        directory.refresh(id, changed ?? false));
    // A change during the first load is not lost, because the signals already arrive.
    await signals.connect();
    await registry.start();

    const timers = [
        setInterval(() => void syncAdapters(), ADAPTER_SYNC_INTERVAL_MS),
        setInterval(() => void quota.flush(), QUOTA_SAVE_INTERVAL_MS)
    ];
    await heartbeat.start();
    logger.info('Worker ready', { workerId, workerName: config.workerName });
    if (isWeakSecret(config.encryptionKey)) logger.warn('ENCRYPTION_KEY is easy to guess. Use a long random value, such as the one of setup.sh');

    await Promise.all([worker.run(), statuses.run()]);

    timers.forEach(clearInterval);
    await quota.flush();
    await log.close();
    await heartbeat.stop();
    await database.close();
    logger.info('Worker stopped');
    process.exit();
}

main().catch(error => {
    createLogger({ service: 'worker' }).error('The worker stopped with an error', { error });
    process.exit(1);
});
