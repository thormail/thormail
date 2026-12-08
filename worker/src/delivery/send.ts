import type { Adapter } from '@thormail/shared/adapters/types';
import { renderTemplate } from '@thormail/shared/templates';
import { TimeoutError, withTimeout } from '@thormail/shared/timeout';
import type { Job } from './job.ts';

const SEND_TIMEOUT_MS = 30_000;
const CONNECTION_ERROR = /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE|EENVELOPE|UND_ERR|timed? ?out/i;

interface RenderedContent {
    subject: string | undefined;
    body: string | undefined;
}

export type SendOutcome =
    | { success: true; providerMessageId: string | undefined; content: RenderedContent | undefined; pauseSeconds: number }
    | { success: false; error: string; isTemporary: boolean; pauseSeconds: number };

function describe(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string' && error) return error;
    return error ? JSON.stringify(error) : 'The adapter gave no reason';
}

function isConnectionError(error: unknown): boolean {
    if (error instanceof TimeoutError) return true;
    if (!(error instanceof Error)) return false;
    const code = 'code' in error ? String(error.code) : '';
    // fetch() hides the real problem in the cause.
    return CONNECTION_ERROR.test(`${code} ${error.message}`) || isConnectionError(error.cause);
}


/** Sends one message with one adapter. Adapters are external code, so nothing they do makes this throw. */
export async function sendWithAdapter(adapter: Adapter, job: Job): Promise<SendOutcome> {
    const { to, subject, body, data } = job.payload;
    try {
        const usesTemplate = data !== undefined && data !== null && Object.keys(data).length > 0;
        const content: RenderedContent = {
            subject: subject && renderTemplate(subject, data),
            body: body && renderTemplate(body, data)
        };
        const result = await withTimeout(Promise.resolve(
            adapter.sendMail({ to, ...content, data: data ?? {}, idempotencyKey: job.id })
        ), SEND_TIMEOUT_MS, `Send timeout (${SEND_TIMEOUT_MS / 1000}s)`);
        const pauseSeconds = Math.max(0, Number(result?.pauseDuration) || 0);
        if (result?.success === true) {
            const id = result.id;
            return {
                success: true,
                providerMessageId: id ? String(id) : undefined,
                content: usesTemplate ? content : undefined,
                pauseSeconds
            };
        }
        return { success: false, error: describe(result?.error), isTemporary: Boolean(result?.isTemporary), pauseSeconds };
    } catch (error) {
        return { success: false, error: describe(error), isTemporary: isConnectionError(error), pauseSeconds: 0 };
    }
}
