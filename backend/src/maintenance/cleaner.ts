import { MAX_PENDING_DAYS } from '@thormail/shared/queue';
import type { Pool } from 'pg';

/** Rows changed in one statement, so a large backlog does not lock the queue for long. */
const EXPIRE_BATCH = 10_000;
/** The applications have this time to receive a change of status. */
const STATUS_EVENT_HOURS = 24;

/** The repeated work that keeps the queue and the quotas right. */
export class Cleaner {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    /** Returns to the queue the jobs of a worker that stopped without warning. A working one renews its jobs before this time. */
    async recoverJobs(): Promise<number> {
        const { rowCount } = await this.#pool.query(`
            UPDATE email_queue SET status = 'pending', locked_at = NULL, updated_at = NOW()
            WHERE status = 'processing' AND COALESCE(locked_at, updated_at, created_at) < NOW() - INTERVAL '5 minutes'
        `);
        return rowCount ?? 0;
    }

    /** The messages that waited too long end as failed, with the reason in their history, so nobody waits for them. */
    async expirePending(): Promise<number> {
        let total = 0;
        for (;;) {
            const { rowCount } = await this.#pool.query(`
                WITH old AS (
                    SELECT id, scheduled_at FROM email_queue
                    WHERE status = 'pending' AND scheduled_at < NOW() - make_interval(days => $1)
                    LIMIT $2
                ), expired AS (
                    UPDATE email_queue AS job SET status = 'failed', updated_at = NOW()
                    FROM old WHERE job.id = old.id AND job.scheduled_at = old.scheduled_at AND job.status = 'pending'
                    RETURNING job.id, job.workspace_id, job.payload
                )
                INSERT INTO worker_logs (queue_id, workspace_id, status, "to", subject, error)
                SELECT id, workspace_id, 'failed_final', payload->>'to', payload->>'subject', $3 FROM expired
            `, [MAX_PENDING_DAYS, EXPIRE_BATCH, `Not sent in ${MAX_PENDING_DAYS} days, so it is too old to send`]);
            total += rowCount ?? 0;
            if ((rowCount ?? 0) < EXPIRE_BATCH) return total;
        }
    }

    /** The changes of status that an application did not receive in a day leave, and the history of the message says so. */
    async expireStatusEvents(): Promise<number> {
        let total = 0;
        for (;;) {
            // The ID of an event has its time inside.
            const { rowCount } = await this.#pool.query(`
                WITH expired AS (
                    DELETE FROM status_events
                    WHERE id IN (SELECT id FROM status_events WHERE id < uuidv7(make_interval(hours => -$1::int)) ORDER BY id LIMIT $2)
                    RETURNING queue_id, workspace_id, webhook_url, event
                )
                INSERT INTO worker_logs (queue_id, workspace_id, status, error)
                SELECT queue_id, workspace_id, 'status_webhook_failed',
                       format('%s did not receive "%s" in %s hours', split_part(webhook_url, '/', 3), event, $1::int)
                FROM expired
            `, [STATUS_EVENT_HOURS, EXPIRE_BATCH]);
            total += rowCount ?? 0;
            if ((rowCount ?? 0) < EXPIRE_BATCH) break;
        }
        // A destination without events forgets its failures. Losing one by a race only means an earlier try.
        await this.#pool.query(`
            DELETE FROM status_destinations AS state
            WHERE GREATEST(claimed_until, next_attempt_at) <= NOW() AND NOT EXISTS (SELECT 1 FROM status_events WHERE destination = state.id)
        `);
        return total;
    }

    /**
     * Starts the monthly count again on the day of each adapter, or on the last day of a shorter month.
     * It looks at the date of the last start, so a day with the backend stopped is not lost.
     */
    async resetQuotas(): Promise<void> {
        await this.#pool.query(`
            UPDATE email_providers_config AS config SET quota_usage = 0, quota_started_on = CURRENT_DATE
            FROM (
                SELECT day, MAX(start) AS start
                FROM generate_series(1, 31) AS day, LATERAL (
                    SELECT month::date + LEAST(day, EXTRACT(DAY FROM month + INTERVAL '1 month' - INTERVAL '1 day')::int) - 1 AS start
                    FROM unnest(ARRAY[date_trunc('month', CURRENT_DATE::timestamp), date_trunc('month', CURRENT_DATE::timestamp) - INTERVAL '1 month']) AS month
                ) AS starts
                WHERE start <= CURRENT_DATE
                GROUP BY day
            ) AS current
            WHERE current.day = COALESCE(config.quota_reset_day, 1) AND config.quota_started_on < current.start
        `);
    }

    async deleteExpired(): Promise<void> {
        for (const table of ['idempotency_keys', 'attempt_counters', 'password_reset_codes']) {
            await this.#pool.query(`DELETE FROM ${table} WHERE expires_at <= NOW()`);
        }
        // The dashboard shows one day.
        await this.#pool.query("DELETE FROM hourly_results WHERE hour < NOW() - INTERVAL '2 days'");
    }
}
