import type { Pool } from 'pg';
import { Batcher } from '../lib/batcher.ts';

/** Bytes that go to PostgreSQL in one statement. */
const MAX_GROUP_SIZE = 8 * 1024 * 1024;
/** Bytes that can wait in memory while PostgreSQL is busy. */
const MAX_WAITING_SIZE = 64 * 1024 * 1024;
/** Classes of PostgreSQL errors that one job can cause to the others: wrong data, constraints and deadlocks. */
const ERRORS_OF_ONE_JOB = /^(?:22|23|40)/;

/** The jobs of one request. All of them are saved or none. */
interface JobRequest {
    /** The first ID also identifies the request. */
    ids: string[];
    /** Each job as JSON, with the fields that SAVE reads. */
    jobs: string[];
    idempotencyKey: string | undefined;
}

/** What happened with a request: it was saved, or an earlier one with the same idempotency key exists. */
type SaveResult = { saved: true } | { saved: false; existingJobId: string };

const SAVE = `
    WITH input AS (
        SELECT * FROM jsonb_to_recordset($1::jsonb) AS job(
            "requestId" uuid, id uuid, "workspaceId" uuid, "adapterId" text, "scheduledAt" timestamptz, "isPrivate" boolean, "webhookUrl" text, payload jsonb
        )
    ),
    requested_keys AS (
        SELECT decode(hash, 'hex') AS hash, "requestId" FROM jsonb_to_recordset($2::jsonb) AS key(hash text, "requestId" uuid)
    ),
    -- A key that is still valid is updated with its own values, so the statement always returns who owns each key.
    current_keys AS (
        INSERT INTO idempotency_keys AS saved (key_hash, job_id, expires_at)
        SELECT DISTINCT ON (hash) hash, "requestId", NOW() + make_interval(secs => $3) FROM requested_keys ORDER BY hash
        ON CONFLICT (key_hash) DO UPDATE SET
            job_id = CASE WHEN saved.expires_at <= NOW() THEN EXCLUDED.job_id ELSE saved.job_id END,
            expires_at = CASE WHEN saved.expires_at <= NOW() THEN EXCLUDED.expires_at ELSE saved.expires_at END
        RETURNING key_hash, job_id
    ),
    rejected AS (
        SELECT requested_keys."requestId", current_keys.job_id AS "existingJobId"
        FROM requested_keys JOIN current_keys ON current_keys.key_hash = requested_keys.hash
        WHERE current_keys.job_id <> requested_keys."requestId"
    ),
    saved_jobs AS (
        INSERT INTO email_queue (workspace_id, payload, status, provider_identifier, requested_adapter, scheduled_at, request_id, is_private, webhook_url)
        SELECT "workspaceId", payload, 'pending', "adapterId", "adapterId", "scheduledAt", id, "isPrivate", "webhookUrl"
        FROM input
        WHERE NOT EXISTS (SELECT 1 FROM rejected WHERE rejected."requestId" = input."requestId")
        RETURNING id, workspace_id, payload, scheduled_at
    ),
    history AS (
        INSERT INTO worker_logs (queue_id, workspace_id, status, "to", subject, created_at)
        SELECT id, workspace_id, CASE WHEN scheduled_at > NOW() + INTERVAL '1 minute' THEN 'scheduled' ELSE 'queued' END,
               payload->>'to', payload->>'subject', NOW()
        FROM saved_jobs
    )
    SELECT "requestId", "existingJobId" FROM rejected
`;

/** Saves accepted messages in the queue. Simultaneous requests share one transaction, which is what makes it fast. */
export class JobStore {
    readonly #pool: Pool;
    readonly #idempotencySeconds: number;
    readonly #requests: Batcher<JobRequest, SaveResult>;

    constructor({ pool, idempotencySeconds }: { pool: Pool; idempotencySeconds: number }) {
        this.#pool = pool;
        this.#idempotencySeconds = idempotencySeconds;
        this.#requests = new Batcher({
            run: requests => this.#save(requests),
            weigh: request => request.jobs.reduce((size, job) => size + job.length, 0),
            maxWeight: MAX_GROUP_SIZE,
            maxWaitingWeight: MAX_WAITING_SIZE
        });
    }

    save(request: JobRequest): Promise<SaveResult> {
        return this.#requests.add(request);
    }

    async findByIdempotencyKey(key: string): Promise<string | undefined> {
        const { rows } = await this.#pool.query<{ job_id: string }>(
            "SELECT job_id FROM idempotency_keys WHERE key_hash = decode($1, 'hex') AND expires_at > NOW()", [key]
        );
        return rows[0]?.job_id;
    }

    async #save(requests: JobRequest[]): Promise<PromiseSettledResult<SaveResult>[]> {
        try {
            const results = await this.#saveTogether(requests);
            return results.map(value => ({ status: 'fulfilled', value }));
        } catch (error) {
            const { code } = error as { code?: unknown };
            if (requests.length === 1 || typeof code !== 'string' || !ERRORS_OF_ONE_JOB.test(code)) throw error;
            // The transaction was undone, so each request can be saved alone.
            const results: PromiseSettledResult<SaveResult>[] = [];
            for (const request of requests) results.push(...await Promise.allSettled([this.#saveAlone(request)]));
            return results;
        }
    }

    async #saveAlone(request: JobRequest): Promise<SaveResult> {
        const [result] = await this.#saveTogether([request]);
        return result as SaveResult;
    }

    async #saveTogether(requests: JobRequest[]): Promise<SaveResult[]> {
        const keys = requests.flatMap(({ idempotencyKey, ids }) => idempotencyKey ? [{ hash: idempotencyKey, requestId: ids[0] }] : []);
        const { rows } = await this.#pool.query<{ requestId: string; existingJobId: string }>(SAVE, [
            `[${requests.flatMap(request => request.jobs).join(',')}]`, JSON.stringify(keys), this.#idempotencySeconds
        ]);
        // The jobs are saved now, so nothing after this point can fail.
        const rejected = new Map(rows.map(row => [row.requestId, row.existingJobId]));
        return requests.map(({ ids }): SaveResult => {
            const existingJobId = rejected.get(ids[0] ?? '');
            return existingJobId ? { saved: false, existingJobId } : { saved: true };
        });
    }
}
