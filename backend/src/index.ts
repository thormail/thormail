import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { findWeakSecrets } from '@thormail/shared/secret-strength';
import { type DatabaseSignals, SignalListener } from '@thormail/shared/signals';
import { alerts, announceChanges, followChanges, scheduler, sessions, startAdapters, startMaintenance } from './composition.ts';
import { config } from './config/env.ts';
import { encryptAlertSettings, migrateCredentials } from './database/credentials-migration.ts';
import { createFirstUser } from './database/first-user.ts';
import { runMigrations } from './database/migrations.ts';
import { createApp } from './http/app.ts';
import { createSignalClient, pool } from './lib/db.ts';
import { logger } from './lib/logger.ts';
import { LiveUpdates } from './live/live-updates.ts';
import { createWorkerAnnouncer } from './workers/announce.ts';

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../database/migrations', import.meta.url));
/** Less than the 10 seconds that Docker waits. */
const MAX_SHUTDOWN_MS = 8_000;

const server = createServer(createApp(config));
const liveUpdates = new LiveUpdates({ server, corsOrigin: config.corsOrigin, sessions, logger });
const signals = new SignalListener<DatabaseSignals>({
    createClient: createSignalClient, logger, onLost: () => shutDown('The database connection was lost', 1)
});

/** Finishes the open requests and closes the connections. */
function shutDown(reason: string, exitCode = 0): void {
    logger.info('Stopping', { reason });
    setTimeout(() => {
        logger.warn('Stopped before finishing the open requests');
        process.exit(exitCode);
    }, MAX_SHUTDOWN_MS).unref();

    liveUpdates.close();
    const tasksFinished = scheduler.stop();
    server.close(async () => {
        await tasksFinished;
        await Promise.allSettled([signals.close(), pool.end()]);
        logger.info('Backend stopped');
        process.exit(exitCode);
    });
    server.closeIdleConnections();
}

/** What only one instance can do. */
async function startMaster(): Promise<void> {
    await runMigrations({ pool, logger, folder: MIGRATIONS_FOLDER });
    const { converted, unreadable } = await migrateCredentials(pool, config.encryptionKey);
    if (converted > 0) logger.info('Adapter credentials converted to the new encryption', { converted });
    if (await encryptAlertSettings(pool, config.encryptionKey)) logger.info('The settings of the alerts are encrypted now');
    if (unreadable.length > 0) logger.error('Some adapter credentials cannot be read. Check ENCRYPTION_KEY', { adapters: unreadable });
    await createFirstUser({ pool, logger, email: config.email, password: config.startupPassword });

    await startMaintenance();
}

async function main(): Promise<void> {
    process.once('SIGTERM', () => shutDown('SIGTERM'));
    process.once('SIGINT', () => shutDown('SIGINT'));

    if (config.isMaster) await startMaster();
    followChanges(signals);
    announceChanges(signals, liveUpdates);
    signals.on('worker_update_signal', createWorkerAnnouncer({
        isMaster: config.isMaster,
        logger,
        notifyDashboards: () => liveUpdates.announce('workers'),
        sendAlert: alert => alerts.send(alert)
    }));
    await signals.connect();
    startAdapters();

    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, resolve);
    });
    logger.info('Backend ready', { port: config.port, isMaster: config.isMaster });
    const weak = findWeakSecrets({ JWT_SECRET: config.jwtSecret, ENCRYPTION_KEY: config.encryptionKey });
    if (weak.length) logger.warn('Some secrets are easy to guess. Use long random values, such as the ones of setup.sh', { secrets: weak });

    if (config.isMaster) {
        // An alert service that does not answer must not delay the start.
        alerts.send({ trigger: 'backend_restarted', title: 'Backend started', lines: ['The main ThorMail backend has just started.'] })
            .catch((error: unknown) => logger.error('Restart alert not sent', { error }));
    }
}

main().catch((error: unknown) => {
    logger.error('The backend cannot start', { error });
    process.exit(1);
});
