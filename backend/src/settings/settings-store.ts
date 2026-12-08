import type { Pool } from 'pg';
import { inTransaction } from '../lib/transaction.ts';

/** The settings of the whole installation, saved as JSON in app_settings. */
export class SettingsStore {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    async read(keys: string[]): Promise<Record<string, unknown>> {
        const { rows } = await this.#pool.query<{ key: string; value: unknown }>('SELECT key, value FROM app_settings WHERE key = ANY($1)', [keys]);
        return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
    }

    /** Changes one that has several parts. Two changes at the same time are done one after the other. */
    async change(key: string, change: (saved: unknown) => unknown): Promise<void> {
        await inTransaction(this.#pool, async client => {
            await client.query("INSERT INTO app_settings (key, value) VALUES ($1, '{}') ON CONFLICT (key) DO NOTHING", [key]);
            const { rows: [saved] } = await client.query<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1 FOR UPDATE', [key]);
            await client.query('UPDATE app_settings SET value = $2 WHERE key = $1', [key, JSON.stringify(change(saved?.value))]);
        });
    }

    /** Saves all of them or none. */
    async save(values: Record<string, unknown>): Promise<void> {
        await this.#pool.query(`
            INSERT INTO app_settings (key, value) SELECT key, value FROM jsonb_each($1::jsonb)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
        `, [JSON.stringify(values)]);
    }
}
