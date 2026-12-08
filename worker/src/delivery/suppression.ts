import { hashRecipient, isSuppressible } from '@thormail/shared/suppression';
import type { Pool } from 'pg';
import type { JobLog } from './job-log.ts';
import type { Job } from './job.ts';

/** The backend rejects these recipients, but one can enter the list while its messages wait in the queue. */
export class SuppressionFilter {
    readonly #pool: Pool;
    readonly #log: JobLog;

    constructor({ pool, log }: { pool: Pool; log: JobLog }) {
        this.#pool = pool;
        this.#log = log;
    }

    /** Ends the jobs for suppressed recipients and returns the others. The jobs must belong to this worker. */
    async apply(jobs: Job[]): Promise<Job[]> {
        const hashes = new Map(jobs.filter(({ payload }) => isSuppressible(payload.type)).map(job => [job, hashRecipient(String(job.payload.to))]));
        if (hashes.size === 0) return jobs;
        const { rows } = await this.#pool.query<{ recipient_hash: string }>(
            'SELECT recipient_hash FROM suppressed_recipients WHERE recipient_hash = ANY($1::uuid[])', [[...hashes.values()]]
        );
        if (rows.length === 0) return jobs;

        const found = new Set(rows.map(row => row.recipient_hash));
        const suppressed = new Set(jobs.filter(job => found.has(hashes.get(job) ?? '')));
        await this.#pool.query(`
            UPDATE email_queue AS job SET status = 'suppressed', updated_at = NOW()
            FROM unnest($1::bigint[], $2::timestamptz[], $3::timestamptz[]) AS claimed(id, scheduled_at, locked_at)
            WHERE job.id = claimed.id AND job.scheduled_at = claimed.scheduled_at
              AND job.status = 'processing' AND job.locked_at = claimed.locked_at
        `, [[...suppressed].map(job => job.id), [...suppressed].map(job => job.scheduledAt), [...suppressed].map(job => job.lockedAt)]);
        for (const job of suppressed) this.#log.record(job, 'suppressed');
        return jobs.filter(job => !suppressed.has(job));
    }
}
