import { type DatabaseOptions, toSignalOptions } from '@thormail/shared/database';
import type { Logger } from '@thormail/shared/logger';
import { type DatabaseSignals, SignalListener } from '@thormail/shared/signals';
import pg from 'pg';

/** @param onLost Called when the connection for signals cannot be recovered. */
export function openDatabase(options: DatabaseOptions, { poolSize, logger, onLost }: {
    poolSize: number;
    logger: Logger;
    onLost: () => void;
}) {
    const pool = new pg.Pool({ ...options, max: poolSize });
    // Without this listener, losing an idle connection would stop the process.
    pool.on('error', error => logger.warn('Idle database connection lost', { error }));

    const signals = new SignalListener<DatabaseSignals>({
        createClient: () => new pg.Client(toSignalOptions(options)), logger, onLost
    });

    return {
        pool,
        signals,
        async close(): Promise<void> {
            await signals.close();
            await pool.end();
        }
    };
}
