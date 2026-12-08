import type { QueueActivity } from '@thormail/shared/activity';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import type { Job } from './job.ts';

const FLUSH_INTERVAL_MS = 1_000;
const MAX_ENTRIES_PER_INSERT = 500;

/** Events shown in the history of a job. The dashboard has a text for each one. */
type JobEvent =
    | 'received'
    | 'attempt'
    | 'success'
    | 'failover'
    | 'quota_exceeded'
    | 'rescheduled'
    | 'failed_final'
    | 'no_active_adapters'
    | 'provider_not_found'
    | 'provider_paused'
    | 'suppressed';

interface EventDetails {
    adapterIdentifier?: string;
    error?: string;
    durationMs?: number;
    metadata?: Record<string, unknown>;
}

/** PostgreSQL cannot store the null character, and one bad text would lose the whole insert. */
const withoutNullCharacter = (_key: string, value: unknown) =>
    typeof value === 'string' ? value.replaceAll('\0', '') : value;

const toText = (value: unknown) =>
    value === undefined || value === null || typeof value === 'string' ? value : JSON.stringify(value);

/** Saves the history of the jobs in groups. The backend also calculates the adapter health from the attempts. */
export class JobLog {
    readonly #pool: Pool;
    readonly #logger: Logger;
    readonly #activity: QueueActivity;
    readonly #workerName: string;
    readonly #timer: NodeJS.Timeout;
    #entries: { workspace_id: string; [column: string]: unknown }[] = [];

    constructor({ pool, logger, activity, workerName }: { pool: Pool; logger: Logger; activity: QueueActivity; workerName: string }) {
        this.#pool = pool;
        this.#logger = logger;
        this.#activity = activity;
        this.#workerName = workerName;
        this.#timer = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS);
    }

    record(job: Job, event: JobEvent, details: EventDetails = {}): void {
        this.#entries.push({
            queue_id: job.id,
            workspace_id: job.workspaceId,
            status: event,
            provider_identifier: details.adapterIdentifier,
            to: toText(job.payload.to),
            subject: toText(job.payload.subject),
            error: details.error,
            created_at: new Date(),
            duration_ms: details.durationMs,
            metadata: { ...details.metadata, attempt: job.attempt, lag_ms: job.lagMs, worker_name: this.#workerName }
        });
        if (this.#entries.length >= MAX_ENTRIES_PER_INSERT) void this.flush();
    }

    async flush(): Promise<void> {
        const entries = this.#entries;
        if (entries.length === 0) return;
        this.#entries = [];
        try {
            // The results of each hour are counted here, once for the whole group and not once for each message.
            await this.#pool.query(`
                WITH entries AS (
                    SELECT * FROM jsonb_to_recordset($1::jsonb) AS entry(
                        queue_id bigint, workspace_id uuid, status text, provider_identifier text, "to" text, subject text,
                        error text, created_at timestamptz, duration_ms integer, metadata jsonb)
                ), counted AS (
                    INSERT INTO hourly_results AS saved (workspace_id, hour, shard, sent, failed)
                    SELECT workspace_id, date_trunc('hour', created_at, 'UTC'), pg_backend_pid() % 16,
                           COUNT(*) FILTER (WHERE status = 'success'), COUNT(*) FILTER (WHERE status = 'failed_final')
                    FROM entries
                    WHERE status IN ('success', 'failed_final') AND EXISTS (SELECT FROM workspaces WHERE id = workspace_id)
                    GROUP BY 1, 2
                    ORDER BY 1, 2 -- Always the same order, so two workers cannot block each other.
                    ON CONFLICT (workspace_id, hour, shard) DO UPDATE
                    SET sent = saved.sent + EXCLUDED.sent, failed = saved.failed + EXCLUDED.failed
                )
                INSERT INTO worker_logs
                    (queue_id, workspace_id, status, provider_identifier, "to", subject, error, created_at, duration_ms, metadata)
                SELECT queue_id, workspace_id, status, provider_identifier, "to", subject, error, created_at, duration_ms, metadata
                FROM entries
            `, [JSON.stringify(entries, withoutNullCharacter)]);
            for (const entry of entries) this.#activity.mark(entry.workspace_id);
        } catch (error) {
            // The history is not worth stopping the delivery or filling the memory.
            this.#logger.error('Job history lost', { error, entries: entries.length });
        }
    }

    async close(): Promise<void> {
        clearInterval(this.#timer);
        await this.flush();
        await this.#activity.flush();
    }
}
