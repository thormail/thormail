import type { QueueActivity } from '@thormail/shared/activity';
import type { Pool } from 'pg';
import { isObject } from '@thormail/shared/json';
import { renderTemplate } from '@thormail/shared/templates';
import { UUID } from '@thormail/shared/uuid';
import { HttpError } from '../http/errors.ts';

/**
 * The subject is the one that was sent, with its variables filled in. A message that is not sent yet brings its data only when
 * its subject has variables. The content can be large, and it is not here: the open dashboards ask for the lists every few seconds.
 */
const COLUMNS = `
    id, request_id, status, payload->>'to' AS "to", attempts, provider_identifier, scheduled_at, created_at, updated_at,
    COALESCE(response->'compiled'->>'subject', payload->>'subject') AS subject,
    CASE WHEN response->'compiled' IS NULL AND strpos(payload->>'subject', '{{') > 0 THEN payload->'data' END AS data
`;

/** The subject as its recipient will see it. One that cannot be filled in stays as it was written. */
function toQueuedJob({ data, ...job }: QueuedJob & { data: unknown }): QueuedJob {
    if (!isObject(data) || job.subject === null) return job;
    try {
        return { ...job, subject: renderTemplate(job.subject, data) };
    } catch {
        return job;
    }
}
const HISTORY_COLUMNS = 'id, queue_id, workspace_id, status, provider_identifier, "to", subject, error, created_at, metadata, duration_ms';
const CLEAR_BATCH = 5_000;
/** Less than the time that a browser or a proxy waits for an answer. */
const CLEAR_TIME_MS = 10_000;
const MAX_LISTED = 10_000;

const JOB_ID = /^\d{1,18}$/;

const MAX_WORDS = 8;

/** Each word that the user writes finds the words that start with it. Only letters and digits reach the query. */
export function toWordQuery(search: string): string {
    return search.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, MAX_WORDS).map(word => `${word}:*`).join(' & ');
}

/** Each kind of search has its own index. A number can be the ID of a message or a word of it. Its values go after the first three. */
function searchCondition(search: string, words: string): { sql: string; values: string[] } {
    if (UUID.test(search)) return { sql: 'request_id = $4::uuid', values: [search] };
    // A retry moves the message to another time, so the words are found by its ID.
    const matching = (parameter: string) => `id IN (SELECT queue_id FROM message_words WHERE workspace_id = $1 AND words @@ to_tsquery('simple', ${parameter}))`;
    if (JOB_ID.test(search)) return { sql: `(id = $4::bigint OR ${matching('$5')})`, values: [search, words] };
    return { sql: matching('$4'), values: [words] };
}

interface QueuedJob {
    id: string;
    request_id: string | null;
    status: string;
    to: string | null;
    subject: string | null;
    attempts: number;
    provider_identifier: string | null;
    scheduled_at: Date;
    created_at: Date;
    updated_at: Date;
}

/** The jobs as the dashboard shows and changes them. A job of another workspace does not exist. */
export class JobBoard {
    readonly #pool: Pool;
    readonly #activity: QueueActivity;

    constructor({ pool, activity }: { pool: Pool; activity: QueueActivity }) {
        this.#pool = pool;
        this.#activity = activity;
    }

    /**
     * Newest first. The jobs that still have to be sent are always included, whatever the range is.
     * Only the first ones are counted and have pages: nobody reads thousands of pages, and the filters find the rest.
     */
    async list(workspaceId: string, { daysBefore, statuses, search, page, limit }: {
        /** 0 is only today. */
        daysBefore: number;
        /** Empty means all. */
        statuses: string[];
        /** The address of the recipient, or the ID of the message. */
        search?: string | undefined;
        page: number;
        limit: number;
    }): Promise<{ jobs: QueuedJob[]; total: number; isLimited: boolean }> {
        const words = search ? toWordQuery(search) : '';
        // Without a letter or a digit nothing can match, and an empty query is an error of PostgreSQL.
        if (search && !words && !UUID.test(search)) return { jobs: [], total: 0, isLimited: false };
        const condition = search ? searchCondition(search, words) : undefined;
        const values: unknown[] = [workspaceId, statuses, daysBefore, ...condition?.values ?? []];
        const filter = `
            WHERE workspace_id = $1
              AND (cardinality($2::text[]) = 0 OR status = ANY($2))
              AND (scheduled_at >= CURRENT_DATE - $3::int OR status IN ('pending', 'processing'))
              ${condition ? `AND ${condition.sql}` : ''}
        `;
        const offset = (page - 1) * limit;
        const [jobs, count] = await Promise.all([
            this.#pool.query<QueuedJob & { data: unknown }>(
                `SELECT ${COLUMNS} FROM email_queue ${filter} ORDER BY scheduled_at DESC, id DESC LIMIT ${offset < MAX_LISTED ? limit : 0} OFFSET ${Math.min(offset, MAX_LISTED)}`, values
            ),
            this.#pool.query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM (SELECT FROM email_queue ${filter} LIMIT ${MAX_LISTED + 1}) AS found`, values)
        ]);
        const total = count.rows[0]?.total ?? 0;
        return { jobs: jobs.rows.map(toQueuedJob), total: Math.min(total, MAX_LISTED), isLimited: total > MAX_LISTED };
    }

    /** What the application asked to send. The emails of ThorMail itself can have a code that gives access to an account. */
    async content(workspaceId: string, jobId: string): Promise<object> {
        const { rows: [job] } = await this.#pool.query<{ payload: object; is_private: boolean }>('SELECT payload, is_private FROM email_queue WHERE id = $1 AND workspace_id = $2', [jobId, workspaceId]);
        if (!job) throw new HttpError(404, 'Job not found');
        if (job.is_private) throw new HttpError(403, 'queue.private');
        return job.payload;
    }

    async history(workspaceId: string, jobId: string): Promise<unknown[]> {
        const { rows } = await this.#pool.query(
            `SELECT ${HISTORY_COLUMNS} FROM worker_logs WHERE queue_id = $1 AND workspace_id = $2 ORDER BY created_at, id`, [jobId, workspaceId]
        );
        return rows;
    }

    /** The last events of all the jobs, newest first. */
    async todayHistory(workspaceId: string, { after, limit }: { after?: Date | undefined; limit: number }): Promise<unknown[]> {
        const { rows } = await this.#pool.query(`
            SELECT ${HISTORY_COLUMNS} FROM worker_logs
            WHERE workspace_id = $1 AND created_at >= CURRENT_DATE AND ($2::timestamptz IS NULL OR created_at > $2)
            ORDER BY created_at DESC, id DESC
            LIMIT $3
        `, [workspaceId, after ?? null, limit]);
        return rows;
    }

    /** Sends again a job that ended without success. */
    retry(workspaceId: string, jobId: string): Promise<QueuedJob> {
        return this.#sendAgain(workspaceId, jobId, {
            from: ['failed', 'bounced', 'rejected', 'discarded'], message: 'Sent again by a user', conflict: 'Only a job that failed can be sent again'
        });
    }

    /** Takes a job from a worker that does not answer. If the worker was still sending it, the message arrives twice. */
    release(workspaceId: string, jobId: string): Promise<QueuedJob> {
        return this.#sendAgain(workspaceId, jobId, {
            from: ['processing'], message: 'Manually released from processing by user', conflict: 'Only a job in process can be released'
        });
    }

    async discard(workspaceId: string, jobId: string): Promise<void> {
        const { rowCount } = await this.#pool.query(`
            WITH job AS (
                UPDATE email_queue SET status = 'discarded', updated_at = NOW()
                WHERE id = $1 AND workspace_id = $2 AND status = 'pending'
                RETURNING id, workspace_id
            )
            INSERT INTO worker_logs (queue_id, workspace_id, status, error)
            SELECT id, workspace_id, 'discarded', 'Manually discarded by user' FROM job
        `, [jobId, workspaceId]);
        if (!rowCount) await this.#reject(workspaceId, jobId, 'Only a pending job can be discarded');
        this.#activity.mark(workspaceId);
    }

    /**
     * Discards what waits, in small groups, so the workers and the API do not stop.
     * Millions of messages need several calls, until it says that it finished.
     */
    async discardPending(workspaceId: string, { timeMs = CLEAR_TIME_MS } = {}): Promise<{ count: number; isFinished: boolean }> {
        const end = performance.now() + timeMs;
        let count = 0;
        for (;;) {
            const { rowCount } = await this.#pool.query(`
                WITH batch AS (
                    SELECT id, scheduled_at FROM email_queue
                    WHERE workspace_id = $1 AND status = 'pending'
                    LIMIT ${CLEAR_BATCH}
                    FOR UPDATE SKIP LOCKED
                ), jobs AS (
                    UPDATE email_queue AS job SET status = 'discarded', updated_at = NOW()
                    FROM batch WHERE job.id = batch.id AND job.scheduled_at = batch.scheduled_at
                    RETURNING job.id, job.workspace_id
                )
                INSERT INTO worker_logs (queue_id, workspace_id, status, error)
                SELECT id, workspace_id, 'discarded', 'Manually cleared by user' FROM jobs
            `, [workspaceId]);
            count += rowCount ?? 0;
            if (rowCount) this.#activity.mark(workspaceId);
            if (!rowCount || rowCount < CLEAR_BATCH) return { count, isFinished: true };
            if (performance.now() >= end) return { count, isFinished: false };
        }
    }

    /** The job starts from zero, with the adapter that was asked for and not the last one that failed. */
    async #sendAgain(workspaceId: string, jobId: string, { from, message, conflict }: {
        from: string[];
        message: string;
        conflict: string;
    }): Promise<QueuedJob> {
        const { rows: [job] } = await this.#pool.query<QueuedJob & { data: unknown }>(`
            WITH job AS (
                UPDATE email_queue
                SET status = 'pending', attempts = 0, scheduled_at = NOW(), locked_at = NULL, updated_at = NOW(),
                    provider_identifier = requested_adapter, response = NULL, message_id_hash = NULL
                WHERE id = $1 AND workspace_id = $2 AND status = ANY($3)
                RETURNING ${COLUMNS}
            ), history AS (
                INSERT INTO worker_logs (queue_id, workspace_id, status, error) SELECT id, $2, 'queued', $4 FROM job
            )
            SELECT * FROM job
        `, [jobId, workspaceId, from, message]);
        if (!job) return this.#reject(workspaceId, jobId, conflict);
        this.#activity.mark(workspaceId);
        return toQueuedJob(job);
    }

    async #reject(workspaceId: string, jobId: string, conflict: string): Promise<never> {
        const { rowCount } = await this.#pool.query('SELECT 1 FROM email_queue WHERE id = $1 AND workspace_id = $2', [jobId, workspaceId]);
        throw rowCount ? new HttpError(409, conflict) : new HttpError(404, 'Job not found');
    }
}
