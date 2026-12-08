import type { MessageEvent, QueuedMessage } from './message.ts';

/** One trip through the queue. Sending a message again by hand starts another one. */
export interface Run {
    startedAt: number;
    /** Without it, the message is still on its way. */
    finishedAt: number | undefined;
    /** It can be newer than the message, which comes from a list. */
    status: string;
}

const ENTRIES = new Set(['queued', 'scheduled']);
const RESULTS: Record<string, string> = { success: 'completed', failed_final: 'failed' };
const ACTIVE = new Set(['pending', 'processing']);

/** @returns Undefined when the time means nothing: the message was never sent, or its history was deleted. */
export function measureRun(message: Pick<QueuedMessage, 'status' | 'created_at' | 'scheduled_at'>, events: MessageEvent[]): Run | undefined {
    const steps = events.slice(Math.max(0, events.findLastIndex(({ status }) => ENTRIES.has(status))));
    const end = steps.find(({ status }) => Object.hasOwn(RESULTS, status));
    const isActive = ACTIVE.has(message.status);
    if (!end && !isActive) return undefined;
    return {
        startedAt: findStart(message, steps),
        finishedAt: end && Date.parse(end.created_at),
        status: end && isActive ? RESULTS[end.status] ?? message.status : message.status
    };
}

/** The time that the user asked to wait is not a delay. */
function findStart(message: Pick<QueuedMessage, 'created_at' | 'scheduled_at'>, steps: MessageEvent[]): number {
    const [entry] = steps;
    if (entry?.status !== 'scheduled') return Date.parse(entry?.created_at ?? message.created_at);
    const taken = steps.find(({ status }) => status === 'received');
    return taken ? Date.parse(taken.created_at) - Number(taken.metadata?.lag_ms ?? 0) : Date.parse(message.scheduled_at);
}
