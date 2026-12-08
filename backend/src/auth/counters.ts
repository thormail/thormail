import type { Pool } from 'pg';

/** Counts attempts in a time window. The count is shared by all the backend instances. */
export class Counters {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    async increment(key: string, windowSeconds: number): Promise<{ count: number; secondsLeft: number }> {
        const { rows } = await this.#pool.query<{ count: number; secondsLeft: number }>(`
            INSERT INTO attempt_counters AS counter (key, count, expires_at)
            VALUES ($1, 1, NOW() + make_interval(secs => $2))
            ON CONFLICT (key) DO UPDATE SET
                count = CASE WHEN counter.expires_at <= NOW() THEN 1 ELSE counter.count + 1 END,
                expires_at = CASE WHEN counter.expires_at <= NOW() THEN EXCLUDED.expires_at ELSE counter.expires_at END
            RETURNING count, CEIL(EXTRACT(EPOCH FROM expires_at - NOW()))::int AS "secondsLeft"
        `, [key, windowSeconds]);
        return rows[0] as { count: number; secondsLeft: number };
    }

    /** Makes the count last this long from now. */
    async extend(key: string, seconds: number): Promise<void> {
        await this.#pool.query('UPDATE attempt_counters SET expires_at = NOW() + make_interval(secs => $2) WHERE key = $1', [key, seconds]);
    }

    async reset(key: string): Promise<void> {
        await this.#pool.query('DELETE FROM attempt_counters WHERE key = $1', [key]);
    }
}
