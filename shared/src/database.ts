import { readFileSync } from 'node:fs';
import type { EnvReader } from './env.ts';

const CONNECT_TIMEOUT_MS = 10_000;
const SIGNAL_QUERY_TIMEOUT_MS = 10_000;
/** A query that takes longer is stuck. The migrations and the partitions turn it off for their long work. */
const STATEMENT_TIMEOUT_MS = 60_000;

/** The options of `pg` to connect to the database. */
export interface DatabaseOptions {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
    /** Without `ca` and `rejectUnauthorized`, the traffic is encrypted but the certificate is not verified. */
    ssl: false | { rejectUnauthorized: boolean; ca?: string };
    connectionTimeoutMillis: number;
    statement_timeout: number;
}

/** `DB_SSL` encrypts. `DB_SSL_VERIFY` also checks the certificate with the public authorities, and `DB_SSL_CA` with your own. */
function readSsl(env: EnvReader): DatabaseOptions['ssl'] {
    const caFile = env.string('DB_SSL_CA', '');
    if (caFile) return { rejectUnauthorized: true, ca: readFileSync(caFile, 'utf8') };
    if (env.boolean('DB_SSL_VERIFY', false)) return { rejectUnauthorized: true };
    return env.boolean('DB_SSL', false) && { rejectUnauthorized: false };
}

/** Reads the `DB_*` variables, which are the same in the backend and the workers. */
export function readDatabaseOptions(env: EnvReader): DatabaseOptions {
    return {
        host: env.string('DB_HOST', 'localhost'),
        port: env.integer('DB_PORT', 5432, { min: 1, max: 65535 }),
        user: env.string('DB_USER'),
        password: env.string('DB_PASSWORD'),
        database: env.string('DB_NAME', 'thormail_db'),
        ssl: readSsl(env),
        connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
        statement_timeout: STATEMENT_TIMEOUT_MS
    };
}

/** For the connection of a SignalListener, which must notice when the database does not answer. */
export const toSignalOptions = (options: DatabaseOptions) => ({ ...options, query_timeout: SIGNAL_QUERY_TIMEOUT_MS });
