import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type DatabaseOptions, readDatabaseOptions } from '@thormail/shared/database';
import { EnvReader } from '@thormail/shared/env';
import { isLogLevel, type LogLevel } from '@thormail/shared/logger';

interface WorkerConfig {
    database: DatabaseOptions;
    encryptionKey: string;
    /** Fixed identity of this worker in the dashboard. Without it, each start gets a new one. */
    workerId: string | undefined;
    workerName: string;
    /** Most jobs claimed at a time. */
    batchSize: number;
    /** Messages sent at the same time. */
    concurrency: number;
    /** Total attempts to send a message before it fails. */
    maxAttempts: number;
    extensionsFolder: string;
    /** Used when the dashboard has no registry configured. */
    npmRegistry: string | undefined;
    /** Touched after each heartbeat that reached the database. The health check of the Docker image reads its time. */
    aliveFile: string | undefined;
    logLevel: LogLevel;
}

/** Reads the configuration. The `--name`, `--batch-size` and `--max-retries` arguments win over the environment. */
export function readConfig(environment: Record<string, string | undefined>, args: string[]): WorkerConfig {
    const { values } = parseArgs({
        args,
        strict: false,
        options: { name: { type: 'string' }, 'batch-size': { type: 'string' }, 'max-retries': { type: 'string' } }
    });
    const argument = (name: string) => typeof values[name] === 'string' ? values[name] : undefined;

    const env = new EnvReader({
        ...environment,
        WORKER_NAME: argument('name') ?? environment.WORKER_NAME,
        BATCH_SIZE: argument('batch-size') ?? environment.BATCH_SIZE,
        MAX_RETRIES: argument('max-retries') ?? environment.MAX_RETRIES
    });
    const logLevel = env.string('LOG_LEVEL', 'info');

    const config: WorkerConfig = {
        database: readDatabaseOptions(env),
        encryptionKey: env.string('ENCRYPTION_KEY'),
        workerId: env.optional('WORKER_ID'),
        workerName: env.string('WORKER_NAME', hostname()),
        batchSize: env.integer('BATCH_SIZE', 100, { min: 1 }),
        concurrency: env.integer('CONCURRENCY', 5, { min: 1 }),
        maxAttempts: env.integer('MAX_RETRIES', 5, { min: 1 }),
        extensionsFolder: resolve(env.string('EXTENSIONS_PATH', 'extensions')),
        npmRegistry: env.optional('NPM_REGISTRY'),
        aliveFile: env.optional('ALIVE_FILE'),
        logLevel: isLogLevel(logLevel) ? logLevel : 'info'
    };
    env.assertValid();
    return config;
}
