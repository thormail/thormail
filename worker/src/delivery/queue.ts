import { MAX_PENDING_DAYS } from '@thormail/shared/queue';
import type { Pool } from 'pg';
import type { Job, JobPayload } from './job.ts';

/** The limit also lets PostgreSQL skip the old partitions. */
const MAX_AGE = `${MAX_PENDING_DAYS} days`;

interface JobRow {
    id: string;
    workspace_id: string;
    payload: JobPayload;
    provider_identifier: string | null;
    attempts: number;
    scheduled_at: string;
    locked_at: string;
    lag_ms: number;
}

function toJob(row: JobRow): Job {
    return {
        id: row.id,
        workspaceId: row.workspace_id,
        payload: row.payload,
        adapterIdentifier: row.provider_identifier,
        attempt: row.attempts,
        scheduledAt: row.scheduled_at,
        lockedAt: row.locked_at,
        lagMs: Math.max(0, Math.round(row.lag_ms))
    };
}

/** The jobs in PostgreSQL. A claimed job belongs to this worker while its `locked_at` does not change. */
export class JobQueue {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    /** Takes due jobs of these workspaces, oldest first. Two workers never take the same one. */
    async claim(workspaceIds: string[], limit: number): Promise<Job[]> {
        const { rows } = await this.#pool.query<JobRow>(`
            WITH due AS (
                SELECT job.id, job.scheduled_at
                FROM unnest($1::uuid[]) AS workspace(id)
                -- Workspace by workspace, the index gives the oldest ones without reading the whole queue.
                CROSS JOIN LATERAL (
                    SELECT id, scheduled_at
                    FROM email_queue
                    WHERE status = 'pending'
                      AND workspace_id = workspace.id
                      AND scheduled_at BETWEEN NOW() - INTERVAL '${MAX_AGE}' AND NOW()
                    ORDER BY scheduled_at, id
                    LIMIT $2
                    FOR UPDATE SKIP LOCKED
                ) AS job
                ORDER BY job.scheduled_at, job.id
                LIMIT $2
            )
            UPDATE email_queue AS job
            SET status = 'processing', locked_at = clock_timestamp(), attempts = job.attempts + 1, updated_at = NOW()
            FROM due
            WHERE job.id = due.id AND job.scheduled_at = due.scheduled_at
            RETURNING job.id, job.workspace_id, job.payload, job.provider_identifier, job.attempts,
                      job.scheduled_at::text, job.locked_at::text,
                      (EXTRACT(EPOCH FROM NOW() - job.scheduled_at) * 1000)::float8 AS lag_ms
        `, [workspaceIds, limit]);
        return rows.map(toJob).sort((a, b) => b.lagMs - a.lagMs);
    }

    /** Extends the claim. Returns false if the job no longer belongs to this worker. */
    async renewClaim(job: Job): Promise<boolean> {
        const { rows } = await this.#pool.query<{ locked_at: string }>(`
            UPDATE email_queue SET locked_at = clock_timestamp()
            WHERE id = $1 AND scheduled_at = $2::timestamptz AND status = 'processing' AND locked_at = $3::timestamptz
            RETURNING locked_at::text
        `, [job.id, job.scheduledAt, job.lockedAt]);
        if (!rows[0]) return false;
        job.lockedAt = rows[0].locked_at;
        return true;
    }

    /** The message was sent, so this is saved even if the claim was lost. */
    async complete(job: Job, { adapterIdentifier, messageIdHash, response }: {
        adapterIdentifier: string;
        messageIdHash: string | null;
        response: object;
    }): Promise<void> {
        await this.#pool.query(`
            UPDATE email_queue
            SET status = 'completed', provider_identifier = $3, message_id_hash = $4, response = $5, updated_at = NOW()
            WHERE id = $1 AND scheduled_at = $2::timestamptz
        `, [job.id, job.scheduledAt, adapterIdentifier, messageIdHash, JSON.stringify(response)]);
    }

    async fail(job: Job, adapterIdentifier: string): Promise<void> {
        await this.#pool.query(`
            UPDATE email_queue
            SET status = 'failed', provider_identifier = $4, updated_at = NOW()
            WHERE id = $1 AND scheduled_at = $2::timestamptz AND status = 'processing' AND locked_at = $3::timestamptz
        `, [job.id, job.scheduledAt, job.lockedAt, adapterIdentifier]);
    }

    /** @param countAttempt False when nothing was sent, so waiting does not use up the attempts. */
    async reschedule(job: Job, { delaySeconds, countAttempt }: { delaySeconds: number; countAttempt: boolean }): Promise<void> {
        await this.#pool.query(`
            UPDATE email_queue
            SET status = 'pending', locked_at = NULL, updated_at = NOW(),
                scheduled_at = NOW() + make_interval(secs => $4),
                attempts = attempts - $5
            WHERE id = $1 AND scheduled_at = $2::timestamptz AND status = 'processing' AND locked_at = $3::timestamptz
        `, [job.id, job.scheduledAt, job.lockedAt, delaySeconds, countAttempt ? 0 : 1]);
    }
}
