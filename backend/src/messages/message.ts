import { isObject, type JsonObject } from '@thormail/shared/json';
import { parseWebhookUrl } from '@thormail/shared/webhook-address';
import { HttpError } from '../http/errors.ts';

/** Not one regular expression: its time would grow with the square of the length, and `to` can be as long as the request. */
export function isEmail(text: string): boolean {
    const [name, domain, extra] = text.split('@', 3);
    if (!name || !domain || extra !== undefined || /\s/.test(text)) return false;
    return domain.slice(1, -1).includes('.');
}

/** PostgreSQL cannot save the null character or half of a surrogate pair. JSON.stringify writes both as an escape. */
const CONTENT_NOT_STORABLE = /(?<!\\)(?:\\\\)*\\u(?:0000|d[89a-f])/;
const MAX_YEAR = 9999;

/** A message as the caller sent it, already checked. */
export interface Message {
    to: string | number;
    type: string;
    subject: string | undefined;
    body: unknown;
    templateId: unknown;
    adapterId: string | undefined;
    scheduledAt: Date;
    /** Where the application wants to know its changes of status. It is not a part of the content. */
    webhookUrl: string | undefined;
    /** `data` and any other field of the caller. They are saved with the message. */
    others: JsonObject;
}

export function parseMessage(input: unknown, now: Date): Message {
    if (!isObject(input)) throw new HttpError(400, 'A message must be a JSON object');
    const { to, type: givenType, subject, body, templateId, adapterId, scheduledAt, webhookUrl, data, ...rest } = input;
    const type = givenType ?? 'EMAIL';

    if (!to) throw new HttpError(400, 'Missing "to" field');
    if (typeof to !== 'string' && typeof to !== 'number') throw new HttpError(400, 'Invalid "to" field');
    if (typeof type !== 'string') throw new HttpError(400, 'Invalid "type" field');
    if (subject && typeof subject !== 'string') throw new HttpError(400, 'Invalid "subject" field');
    if (adapterId && typeof adapterId !== 'string') throw new HttpError(400, 'Invalid "adapterId" field');
    if (type === 'EMAIL') {
        if (!isEmail(String(to))) throw new HttpError(400, 'Invalid email format', { code: 'invalid_email' });
        if (!subject && !templateId) throw new HttpError(400, 'Missing "subject" field', { code: 'missing_subject' });
    }
    return {
        to,
        type,
        subject: subject ? subject as string : undefined,
        body,
        templateId: templateId || undefined,
        adapterId: adapterId ? adapterId as string : undefined,
        scheduledAt: parseSchedule(scheduledAt, now),
        webhookUrl: parseWebhook(webhookUrl),
        others: data ? { ...rest, data } : rest
    };
}

/** An empty text is a mistake of the caller, who would wait for notices that never come. */
function parseWebhook(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    const url = parseWebhookUrl(value);
    if (!url) throw new HttpError(400, 'Invalid "webhookUrl" field: it must be a public HTTPS address', { code: 'invalid_webhook_url' });
    return url;
}

/** A time that has passed means now. */
function parseSchedule(value: unknown, now: Date): Date {
    if (!value) return now;
    const date = typeof value === 'string' || typeof value === 'number' ? new Date(value) : undefined;
    if (!date || Number.isNaN(date.getTime()) || date.getUTCFullYear() > MAX_YEAR) {
        throw new HttpError(400, 'Invalid "scheduledAt" field', { code: 'invalid_schedule' });
    }
    return date > now ? date : now;
}

export function serialize(value: object): string {
    const json = JSON.stringify(value);
    if (CONTENT_NOT_STORABLE.test(json)) {
        throw new HttpError(400, 'The message has characters that cannot be saved', { code: 'invalid_content' });
    }
    return json;
}
