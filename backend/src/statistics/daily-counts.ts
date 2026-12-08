import type { Pool } from 'pg';
import { TtlCache } from '../lib/ttl-cache.ts';

/** The messages of one day with the same adapter and status. */
export interface DailyCount {
    /** For example `2026-12-07`. */
    date: string;
    /** 0 is today. Negative for messages that wait for a later day. */
    daysAgo: number;
    adapter: string;
    status: string;
    count: number;
}

/** The dashboards ask for many numbers at once, and all come from the same rows. A signal says when they change. */
const CACHE_MS = 30_000;

/** How many messages each workspace has for each day. PostgreSQL updates it with every change of the queue. */
export class DailyCounts {
    readonly #counts: TtlCache<DailyCount[]>;

    constructor(pool: Pool) {
        this.#counts = new TtlCache({
            ttlMs: CACHE_MS,
            load: async key => {
                const [workspaceId, daysBefore] = key.split(':');
                const { rows } = await pool.query<DailyCount>(`
                    SELECT stat_date::text AS date, CURRENT_DATE - stat_date AS "daysAgo", provider AS adapter, status,
                           SUM(count_val)::float8 AS count
                    FROM thormail_analytics_realtime
                    WHERE workspace_id = $1 AND stat_date >= CURRENT_DATE - $2::int
                    GROUP BY stat_date, provider, status
                    HAVING SUM(count_val) > 0
                    ORDER BY stat_date
                `, [workspaceId, daysBefore]);
                return rows;
            }
        });
    }

    refresh(workspaceId: string): void {
        this.#counts.deleteGroup(`${workspaceId}:`);
    }

    /** @param daysBefore 0 is only today. */
    async list(workspaceId: string, daysBefore: number): Promise<DailyCount[]> {
        return await this.#counts.get(`${workspaceId}:${daysBefore}`) ?? [];
    }
}
