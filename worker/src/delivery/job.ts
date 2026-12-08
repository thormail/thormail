export interface JobPayload {
    to: string;
    subject?: string;
    body?: string;
    type?: string;
    data?: Record<string, unknown>;
}

export interface Job {
    id: string;
    workspaceId: string;
    payload: JobPayload;
    /** The only adapter that can send it, or null when any adapter of the workspace can. */
    adapterIdentifier: string | null;
    /** Number of this attempt, from 1. */
    attempt: number;
    /** Part of the primary key. It is text to keep the microseconds. */
    scheduledAt: string;
    /** Identifies the claim of this worker. It is text to keep the microseconds. */
    lockedAt: string;
    /** How long the job waited after its scheduled time. */
    lagMs: number;
}
