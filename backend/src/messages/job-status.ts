import { isObject } from '@thormail/shared/json';
import type { Pool } from 'pg';

/** The status that the API shows for each one of the queue. */
const PUBLIC_STATUS: Record<string, string> = {
    pending: 'pending',
    processing: 'processing',
    completed: 'success',
    delivered: 'success',
    opened: 'success',
    clicked: 'success',
    failed: 'failed',
    bounced: 'bounced',
    rejected: 'bounced',
    complained: 'bounced',
    discarded: 'discarded'
};

interface JobRow {
    id: string;
    status: string;
    response: unknown;
    provider_identifier: string | null;
    created_at: Date;
}

export async function findJobStatus(pool: Pool, { workspaceId, jobId }: { workspaceId: string; jobId: string }) {
    const { rows: [job] } = await pool.query<JobRow>(`
        SELECT id, status, CASE WHEN is_private THEN response - 'compiled' ELSE response END AS response, provider_identifier, created_at
        FROM email_queue
        WHERE request_id = $1 AND workspace_id = $2
        LIMIT 1
    `, [jobId, workspaceId]);
    if (!job) return undefined;

    const status = PUBLIC_STATUS[job.status] ?? 'unknown';
    const error = ['failed', 'bounced'].includes(status) ? await findError(pool, job) : undefined;
    return {
        status,
        response: job.response,
        provider_identifier: job.provider_identifier,
        created_at: job.created_at,
        ...(error && { error })
    };
}

async function findError(pool: Pool, job: JobRow): Promise<object | undefined> {
    const { rows } = await pool.query<{ error: string | null }>(`
        SELECT error FROM worker_logs
        WHERE queue_id = $1 AND status = 'failed_final' AND created_at >= $2
        ORDER BY created_at DESC
        LIMIT 1
    `, [job.id, job.created_at]);
    const text = rows[0]?.error;
    if (!text) return undefined;
    try {
        const parsed: unknown = JSON.parse(text);
        if (isObject(parsed)) return parsed;
    } catch {
        // Most errors are plain text.
    }
    return { message: text };
}
