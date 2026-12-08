import type { Pool } from 'pg';

/** A worker reports every few seconds. After this time without news it is gone. */
const SILENCE_SECONDS = 30;

export class WorkerList {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    /** The workers that are running now, on any server. */
    async list(): Promise<unknown[]> {
        const { rows } = await this.#pool.query(`
            SELECT id, hostname, pid, status, current_load, last_heartbeat, started_at, metadata
            FROM worker_nodes
            WHERE last_heartbeat > NOW() - make_interval(secs => $1)
            ORDER BY last_heartbeat DESC
        `, [SILENCE_SECONDS]);
        return rows;
    }

    /** PostgreSQL tells the dashboards about each one. */
    async deleteGone(): Promise<void> {
        await this.#pool.query('DELETE FROM worker_nodes WHERE last_heartbeat < NOW() - make_interval(secs => $1)', [SILENCE_SECONDS]);
    }
}
