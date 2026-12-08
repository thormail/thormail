import { resolve } from 'node:path';
import { type DatabaseOptions, readDatabaseOptions } from '@thormail/shared/database';
import { EnvReader } from '@thormail/shared/env';
import { isLogLevel, type LogLevel } from '@thormail/shared/logger';

export interface BackendConfig {
    db: DatabaseOptions;
    port: number;
    encryptionKey: string;
    /** Signs the sessions of the dashboard. */
    jwtSecret: string;
    /** Exactly one instance is the master. It runs the migrations and the scheduled tasks. */
    isMaster: boolean;
    /** The first user, the owner of the installation, created when there are no users. Without a password, a random one is printed. */
    email: string | undefined;
    startupPassword: string | undefined;
    corsOrigin: '*' | string[];
    /** Number of reverse proxies in front of the backend. 0 means that clients connect to it directly. */
    trustProxyHops: number;
    maxPayloadMb: number;
    idempotencySeconds: number;
    requestsPerMinute: number;
    extensionsFolder: string;
    /** Used when the dashboard has no registry configured. */
    npmRegistry: string | undefined;
    logLevel: LogLevel;
    /** Where people open the dashboard. Passkeys belong to it, so without it there are no passkeys. */
    dashboardUrl: URL | undefined;
}

/**
 * `DASHBOARD_URL`, or the only address of `CORS_ORIGIN`. A browser only lets a passkey work on HTTPS or on localhost.
 * Undefined when there is none, and then passkeys are not offered.
 */
function readDashboardUrl(env: EnvReader, corsOrigin: '*' | string[]): URL | undefined {
    const text = env.optional('DASHBOARD_URL') ?? (corsOrigin !== '*' && corsOrigin.length === 1 ? corsOrigin[0] : undefined);
    if (!text) return undefined;
    const url = URL.parse(text);
    if (!url || !(url.protocol === 'https:' || url.hostname === 'localhost')) {
        env.problem('DASHBOARD_URL must be the HTTPS address of the dashboard, or one on localhost');
        return undefined;
    }
    return url;
}

/** @throws One error that names every missing or invalid variable. */
export function readConfig(environment: Record<string, string | undefined>): BackendConfig {
    const env = new EnvReader(environment);
    const corsOrigin = env.string('CORS_ORIGIN', '*').trim();
    const origins = corsOrigin === '*' ? '*' : corsOrigin.split(',').map(origin => origin.trim()).filter(Boolean);
    const logLevel = env.string('LOG_LEVEL', 'info');

    const config: BackendConfig = {
        db: readDatabaseOptions(env),
        port: env.integer('PORT', 4000, { min: 1, max: 65535 }),
        encryptionKey: env.string('ENCRYPTION_KEY'),
        jwtSecret: env.string('JWT_SECRET'),
        isMaster: env.boolean('MASTER', true),
        email: env.optional('EMAIL'),
        startupPassword: env.optional('STARTUP_PASSWORD'),
        corsOrigin: origins,
        trustProxyHops: env.integer('TRUST_PROXY_HOPS', 1),
        maxPayloadMb: env.integer('MAX_PAYLOAD_MB', 2, { min: 1 }),
        idempotencySeconds: env.integer('IDEMPOTENCY_TTL', 86_400, { min: 1 }),
        // So high by default that only a mistake of an application reaches it.
        requestsPerMinute: env.integer('RATE_LIMIT_PER_MINUTE', 10_000_000, { min: 1 }),
        extensionsFolder: resolve(env.string('EXTENSIONS_PATH', 'extensions')),
        npmRegistry: env.optional('NPM_REGISTRY'),
        logLevel: isLogLevel(logLevel) ? logLevel : 'info',
        dashboardUrl: readDashboardUrl(env, origins)
    };
    env.assertValid();
    return config;
}
