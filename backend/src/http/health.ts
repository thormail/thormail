import type { Logger } from '@thormail/shared/logger';
import type { RequestHandler } from 'express';
import type { Pool } from 'pg';

/** `?output=plain` only says that the process answers. Without it, the database is checked too. */
export function createHealthCheck({ pool, logger }: { pool: Pool; logger: Logger }): RequestHandler {
    return async (request, response) => {
        if (request.query.output === 'plain') {
            response.send('OK');
            return;
        }
        const isConnected = await pool.query('SELECT 1').then(() => true, (error: unknown) => {
            logger.error('The health check cannot use the database', { error });
            return false;
        });
        response.status(isConnected ? 200 : 503).json({
            status: isConnected ? 'ok' : 'error',
            timestamp: new Date().toISOString(),
            services: { database: { status: isConnected ? 'connected' : 'error' } }
        });
    };
}
