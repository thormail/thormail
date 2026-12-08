import { createHash } from 'node:crypto';

/** Saved with the job when it is sent, and calculated again to find the job of a webhook. */
export function hashProviderMessage({ workspaceId, identifier, messageId }: {
    workspaceId: string;
    identifier: string;
    messageId: string;
}): string {
    return createHash('sha256').update(`${workspaceId}-${identifier}-${messageId}`).digest('hex');
}
