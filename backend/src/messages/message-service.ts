import { createHash, randomUUID } from 'node:crypto';
import type { QueueActivity } from '@thormail/shared/activity';
import { isObject, type JsonObject } from '@thormail/shared/json';
import { isSuppressible } from '@thormail/shared/suppression';
import { HttpError } from '../http/errors.ts';
import type { WorkspaceRouter } from '../routing/workspace-router.ts';
import type { SuppressionList } from '../suppression/suppression-list.ts';
import type { TemplateStore } from '../templates/template-store.ts';
import type { JobStore } from './job-store.ts';
import { type Message, parseMessage, serialize } from './message.ts';

const MAX_BATCH_SIZE = 100;

/** Who sends the message, and what came with the request. */
export interface Sender {
    workspaceId: string;
    /** Routing rules can read them. */
    headers?: object;
    idempotencyKey?: string | undefined;
    /** Nobody can read the content in the dashboard or the API. */
    isPrivate?: boolean;
}

/** Accepts messages. An accepted message is already saved in the queue. */
export class MessageService {
    readonly #jobs: JobStore;
    readonly #templates: TemplateStore;
    readonly #suppression: SuppressionList;
    readonly #router: WorkspaceRouter;
    readonly #activity: QueueActivity;

    constructor({ jobs, templates, suppression, router, activity }: {
        jobs: JobStore;
        templates: TemplateStore;
        suppression: SuppressionList;
        router: WorkspaceRouter;
        activity: QueueActivity;
    }) {
        this.#jobs = jobs;
        this.#templates = templates;
        this.#suppression = suppression;
        this.#router = router;
        this.#activity = activity;
    }

    /** Returns the ID of the job. */
    async accept(sender: Sender, input: unknown): Promise<string> {
        const key = await this.#checkKey(sender);
        const message = parseMessage(input, new Date());
        const id = randomUUID();
        const job = await this.#prepare(sender, message, { id, requestId: id, checkSuppression: isSuppressible(message.type) });
        await this.#save(sender, [id], [job], key);
        return id;
    }

    /** Accepts all the messages or none. Returns the IDs in the same order. */
    async acceptBatch(sender: Sender, { emails, ...defaults }: JsonObject): Promise<string[]> {
        if (!Array.isArray(emails) || emails.length === 0) throw new HttpError(400, 'Missing or invalid "emails" list');
        if (emails.length > MAX_BATCH_SIZE) {
            throw new HttpError(400, `Batch size exceeds maximum limit of ${MAX_BATCH_SIZE} emails`, {
                maxAllowed: MAX_BATCH_SIZE, provided: emails.length
            });
        }
        const key = await this.#checkKey(sender);
        if (defaults.templateId && !await this.#templates.find(sender.workspaceId, defaults.templateId)) throw new HttpError(404, 'Template not found');

        const now = new Date();
        const ids = emails.map(() => randomUUID());
        const requestId = ids[0] as string;
        const results = await Promise.allSettled(emails.map(async (email: unknown, index) => {
            const message = parseMessage(isObject(email) ? { ...defaults, ...email } : email, now);
            return this.#prepare(sender, message, { id: ids[index] as string, requestId, checkSuppression: true });
        }));

        const jobs: string[] = [];
        for (const [index, result] of results.entries()) {
            if (result.status === 'fulfilled') {
                jobs.push(result.value);
                continue;
            }
            if (!(result.reason instanceof HttpError)) throw result.reason;
            const { status, message, code } = result.reason;
            const recipient = isObject(emails[index]) ? emails[index].to : undefined;
            throw new HttpError(status === 403 ? 403 : 400, message, { code, index, recipient });
        }
        await this.#save(sender, ids, jobs, key);
        return ids;
    }

    /** Finds the template and the adapter, and returns the job as JSON, ready to save. */
    async #prepare({ workspaceId, headers = {}, isPrivate = false }: Sender, message: Message, { id, requestId, checkSuppression }: {
        id: string;
        requestId: string;
        checkSuppression: boolean;
    }): Promise<string> {
        const { to, type, templateId, scheduledAt, webhookUrl, others } = message;
        const [suppressed, template] = await Promise.all([
            checkSuppression && this.#suppression.has(String(to)),
            templateId === undefined ? undefined : this.#templates.find(workspaceId, templateId)
        ]);
        if (suppressed) throw new HttpError(403, 'Recipient is suppressed', { code: 'suppression_list' });
        if (templateId !== undefined && !template) throw new HttpError(404, 'Template not found');

        const subject = message.subject ?? template?.subject ?? undefined;
        if (type === 'EMAIL' && !subject) throw new HttpError(400, 'Missing "subject"', { code: 'missing_subject' });

        const payload = { ...others, to, type, subject, body: template ? template.html : message.body };
        if (message.adapterId && !await this.#router.hasAdapter(workspaceId, message.adapterId)) {
            throw new HttpError(400, `The adapter "${message.adapterId}" is not configured in this workspace`, { code: 'unknown_adapter' });
        }
        const adapterId = message.adapterId ?? await this.#router.route(workspaceId, { ...payload, headers });
        return serialize({ requestId, id, workspaceId, adapterId, scheduledAt, isPrivate, webhookUrl, payload });
    }

    /** Rejects a repeated request before any other check, because its first answer was "accepted". */
    async #checkKey({ workspaceId, idempotencyKey }: Sender): Promise<string | undefined> {
        if (!idempotencyKey) return undefined;
        const key = createHash('sha256').update(`${workspaceId}:${idempotencyKey}`).digest('hex');
        const existingJobId = await this.#jobs.findByIdempotencyKey(key);
        if (existingJobId) throw repeatedRequest(existingJobId);
        return key;
    }

    async #save({ workspaceId }: Sender, ids: string[], jobs: string[], idempotencyKey: string | undefined): Promise<void> {
        const result = await this.#jobs.save({ ids, jobs, idempotencyKey });
        if (!result.saved) throw repeatedRequest(result.existingJobId);
        this.#activity.mark(workspaceId);
    }
}

const repeatedRequest = (id: string) => new HttpError(409, 'Job already exists', { code: 'idempotency_key_exists', id });
