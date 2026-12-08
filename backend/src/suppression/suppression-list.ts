import { hashRecipient } from '@thormail/shared/suppression';
import type { Pool } from 'pg';
import { Batcher } from '../lib/batcher.ts';

/** Recipients that no workspace can write to. The workers also check it before they send. */
export class SuppressionList {
    readonly #pool: Pool;
    readonly #lookups: Batcher<string, boolean>;

    constructor(pool: Pool) {
        this.#pool = pool;
        this.#lookups = new Batcher({
            run: async hashes => {
                const { rows } = await pool.query<{ recipient_hash: string }>(
                    'SELECT recipient_hash FROM suppressed_recipients WHERE recipient_hash = ANY($1::uuid[])', [hashes]
                );
                const found = new Set(rows.map(row => row.recipient_hash));
                return hashes.map(hash => ({ status: 'fulfilled', value: found.has(hash) }));
            }
        });
    }

    has(recipient: string): Promise<boolean> {
        return this.#lookups.add(hashRecipient(recipient));
    }

    async add(recipient: string): Promise<void> {
        await this.#pool.query('INSERT INTO suppressed_recipients (recipient_hash) VALUES ($1) ON CONFLICT DO NOTHING', [hashRecipient(recipient)]);
    }

    async remove(recipient: string): Promise<void> {
        await this.#pool.query('DELETE FROM suppressed_recipients WHERE recipient_hash = $1', [hashRecipient(recipient)]);
    }

    async count(): Promise<number> {
        const { rows } = await this.#pool.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM suppressed_recipients');
        return rows[0]?.count ?? 0;
    }

    /** The recipients that entered the list in each of the last 30 days, today included. The days without any are not there. */
    async days(): Promise<{ date: string; count: number }[]> {
        const { rows } = await this.#pool.query<{ date: string; count: number }>(`
            SELECT to_char(added_at::date, 'YYYY-MM-DD') AS date, COUNT(*)::int AS count
            FROM suppressed_recipients
            WHERE added_at >= CURRENT_DATE - 29
            GROUP BY added_at::date
            ORDER BY added_at::date
        `);
        return rows;
    }
}
