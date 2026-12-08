import { isObject } from '@thormail/shared/json';
import { renderTemplate } from '@thormail/shared/templates';
import { toText } from '../format.ts';

/** A message of the queue, as the backend sends it. */
export interface QueuedMessage {
    id: string;
    request_id: string | null;
    /** The exact status. */
    status: string;
    to: string | null;
    subject: string | null;
    attempts: number;
    provider_identifier: string | null;
    scheduled_at: string;
    created_at: string;
    updated_at: string;
}

/** What the application asked to send. */
export type MessageContent = Record<string, unknown> & { body?: unknown; data?: unknown };

/** The body as the recipient gets it. The same code fills it in when it is sent. */
export function fillBody({ body, data }: MessageContent): string {
    const text = toText(body);
    try {
        return renderTemplate(text, isObject(data) ? data : undefined);
    } catch {
        // It has a mistake, and it could not be sent.
        return text;
    }
}

export interface MessageEvent {
    id: string;
    status: string;
    provider_identifier: string | null;
    to: string | null;
    subject: string | null;
    error: string | null;
    created_at: string;
    duration_ms: number | null;
    metadata: Record<string, unknown> | null;
}

export const STATUS_GROUPS = {
    pending: ['pending'],
    processing: ['processing'],
    success: ['completed', 'delivered', 'opened', 'clicked'],
    failed: ['failed'],
    bounced: ['bounced', 'rejected', 'complained'],
    suppressed: ['suppressed'],
    discarded: ['discarded']
} as const;
export type StatusGroup = keyof typeof STATUS_GROUPS;

/** Several statuses mean the same for the user. */
export const groupOf = (status: string): string =>
    Object.entries(STATUS_GROUPS).find(([, statuses]) => statuses.some(name => name === status))?.[0] ?? status;

/** What the user sees: a message for later is not the same as one that waits for its turn. */
export function stateOf({ status, attempts, scheduled_at: date }: Pick<QueuedMessage, 'status' | 'attempts' | 'scheduled_at'>, now: number): string {
    if (status !== 'pending' || Date.parse(date) <= now) return groupOf(status);
    return attempts > 0 ? 'retrying' : 'scheduled';
}

export const isForLater = (state: string): boolean => state === 'scheduled' || state === 'retrying';

type MessageAction = 'retry' | 'release' | 'discard';

/** The backend checks the same, because the status can change meanwhile. */
export function actionFor(status: string): MessageAction | undefined {
    if (['failed', 'bounced', 'rejected', 'discarded'].includes(status)) return 'retry';
    if (status === 'processing') return 'release';
    return status === 'pending' ? 'discard' : undefined;
}
