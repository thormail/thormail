import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';

/** Any fixed number. It only has to be different from the other advisory locks of the database. */
const LOCK_ID = 7_406_021;

/**
 * Runs the SQL files that this database does not have yet, in the order of their names and each one in a transaction.
 * Two instances that start together take turns, so a file never runs twice.
 * @throws If a file fails. Its changes are undone, and the files before it stay.
 */
export async function runMigrations({ pool, folder, logger }: { pool: Pool; folder: string; logger: Logger }): Promise<void> {
    const files = (await readdir(folder)).filter(name => name.endsWith('.sql')).sort();
    const client = await pool.connect();
    let failure: Error | undefined;
    try {
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
        await client.query(`
            CREATE TABLE IF NOT EXISTS _migrations (
                id SERIAL PRIMARY KEY,
                filename VARCHAR(255) UNIQUE NOT NULL,
                executed_at TIMESTAMPTZ DEFAULT NOW()
            )
        `);
        const { rows } = await client.query<{ filename: string }>('SELECT filename FROM _migrations');
        const done = new Set(rows.map(row => row.filename));

        for (const filename of files.filter(name => !done.has(name))) {
            const sql = await readFile(join(folder, filename), 'utf8');
            try {
                await client.query('BEGIN');
                // A migration of a large database can take minutes.
                await client.query('SET LOCAL statement_timeout = 0');
                await client.query(sql);
                await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [filename]);
                await client.query('COMMIT');
            } catch (error) {
                throw new Error(`The migration ${filename} failed`, { cause: error });
            }
            logger.info('Migration done', { filename });
        }
        await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
    } catch (error) {
        failure = error as Error;
        throw error;
    } finally {
        // After an error the connection is closed, which undoes the transaction and frees the lock.
        client.release(failure);
    }
}
