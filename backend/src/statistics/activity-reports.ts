import type { Pool } from 'pg';

/** The cost is the same with ten failures and with a million. */
const MAX_FAILURES = 1_000;
const MAX_PROBLEMS = 20;
const HOURS = 24;

/** The reports that need more than the counts of each day. */
export class ActivityReports {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    /** What was sent in each of the last 24 hours, the current one included. The hours without messages are there too. */
    async byHour(workspaceId: string): Promise<{ hour: Date; sent: number; failed: number }[]> {
        const { rows } = await this.#pool.query(`
            SELECT hours.hour, COALESCE(SUM(sent), 0)::float8 AS sent, COALESCE(SUM(failed), 0)::float8 AS failed
            FROM generate_series(
                date_trunc('hour', NOW(), 'UTC') - make_interval(hours => $2), date_trunc('hour', NOW(), 'UTC'), INTERVAL '1 hour'
            ) AS hours(hour)
            LEFT JOIN hourly_results AS results ON results.hour = hours.hour AND results.workspace_id = $1
            GROUP BY hours.hour
            ORDER BY hours.hour
        `, [workspaceId, HOURS - 1]);
        return rows;
    }

    /**
     * Why the last messages of the day failed, with the most common reason first.
     * An error often has the address or the ID of its message. Without them, the same problem is one line and not thousands.
     */
    async problems(workspaceId: string): Promise<{ failures: number; problems: { message: string; count: number; last_at: Date }[] }> {
        const { rows } = await this.#pool.query<{ message: string; count: number; last_at: Date; failures: number }>(`
            WITH failures AS (
                SELECT error, created_at FROM worker_logs
                WHERE workspace_id = $1 AND status = 'failed_final' AND created_at > NOW() - make_interval(hours => $2)
                ORDER BY created_at DESC
                LIMIT $3
            ), reasons AS (
                SELECT created_at, regexp_replace(
                    regexp_replace(left(COALESCE(error, ''), 300), '[^\\s<>"'']+@[^\\s<>"'']+', '…', 'g'),
                    '\\m(?=[\\w-]*\\d)[\\w-]{8,}\\M|\\d{4,}', '…', 'g'
                ) AS message
                FROM failures
            )
            SELECT message, COUNT(*)::int AS count, MAX(created_at) AS last_at, (SUM(COUNT(*)) OVER ())::int AS failures
            FROM reasons GROUP BY message ORDER BY count DESC, last_at DESC LIMIT $4
        `, [workspaceId, HOURS, MAX_FAILURES, MAX_PROBLEMS]);
        return { failures: rows[0]?.failures ?? 0, problems: rows.map(({ message, count, last_at }) => ({ message, count, last_at })) };
    }
}
