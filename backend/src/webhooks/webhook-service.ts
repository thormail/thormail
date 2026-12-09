import type { QueueActivity } from '@thormail/shared/activity';
import { withTimeout } from '@thormail/shared/timeout';
import type { WebhookResult } from '@thormail/shared/adapters/types';
import type { Logger } from '@thormail/shared/logger';
import { hashProviderMessage } from '@thormail/shared/provider-message';
import type { Pool, PoolClient } from 'pg';
import { UUID } from '@thormail/shared/uuid';
import type { ConfiguredAdapters } from '../adapters/configured-adapters.ts';
import { HttpError } from '../http/errors.ts';
import type { SuppressionList } from '../suppression/suppression-list.ts';
import type { EarlyEvents, ProviderEvent } from './early-events.ts';

const WEBHOOK_TIMEOUT_MS = 10_000;


interface Outcome {
    /** New status of the job. */
    status: string;
    /** Event in the history of the job. */
    event: string;
    /** Providers do not send events in order. These statuses say more than the new one, so they stay. */
    keeps: string[];
    isFailure?: boolean;
}

const DELIVERED: Outcome = { status: 'delivered', event: 'webhook_accepted', keeps: ['opened', 'clicked', 'complained'] };
const BOUNCED: Outcome = { status: 'bounced', event: 'webhook_soft_reject', keeps: ['delivered', 'opened', 'clicked', 'complained'], isFailure: true };
const REJECTED: Outcome = { status: 'rejected', event: 'webhook_hard_reject', keeps: [], isFailure: true };
const COMPLAINED: Outcome = { status: 'complained', event: 'webhook_complained', keeps: [], isFailure: true };
const OPENED: Outcome = { status: 'opened', event: 'webhook_opened', keeps: ['clicked', 'complained'] };
const CLICKED: Outcome = { status: 'clicked', event: 'webhook_clicked', keeps: ['complained'] };

const OUTCOMES = new Map([
    ['ACCEPTED', DELIVERED], ['DELIVERED', DELIVERED],
    ['SOFT-REJECT', BOUNCED], ['BOUNCED', BOUNCED],
    ['HARD-REJECT', REJECTED], ['REJECTED', REJECTED],
    ['COMPLAINED', COMPLAINED], ['SPAM', COMPLAINED],
    ['OPENED', OPENED],
    ['CLICKED', CLICKED]
]);

/** The status and the history change together. A result that is not in the contract only goes to the history. */
const APPLY = `
    WITH job AS (
        SELECT id, scheduled_at, payload->>'to' AS recipient, payload->>'subject' AS subject
        FROM email_queue
        WHERE message_id_hash = $1 AND workspace_id = $2
        LIMIT 1
    ), updated AS (
        UPDATE email_queue SET status = $4, updated_at = NOW()
        FROM job
        WHERE email_queue.id = job.id AND email_queue.scheduled_at = job.scheduled_at
          AND $4::text IS NOT NULL AND email_queue.status <> $4 AND email_queue.status <> ALL($5::text[])
    ), history AS (
        INSERT INTO worker_logs (queue_id, workspace_id, status, provider_identifier, "to", subject, error, metadata)
        SELECT id, $2, $6, $3, recipient, subject, $7, $8 FROM job
    )
    SELECT recipient FROM job
`;

type Processed = { status: 'ok'; adapter_status: string; messageId: string } | { status: 'ignored'; reason: string; messageId?: string };

/** Receives what a provider says about the messages it already accepted. The adapter checks that the call is real. */
export class WebhookService {
    readonly #pool: Pool;
    readonly #adapters: ConfiguredAdapters;
    readonly #early: EarlyEvents;
    readonly #suppression: SuppressionList;
    readonly #activity: QueueActivity;
    readonly #logger: Logger;

    constructor({ pool, adapters, early, suppression, activity, logger }: {
        pool: Pool;
        adapters: ConfiguredAdapters;
        early: EarlyEvents;
        suppression: SuppressionList;
        activity: QueueActivity;
        logger: Logger;
    }) {
        this.#pool = pool;
        this.#adapters = adapters;
        this.#early = early;
        this.#suppression = suppression;
        this.#activity = activity;
        this.#logger = logger;
    }

    /** Returns undefined if the workspace does not have the adapter. */
    async receive({ workspaceId, identifier, event, headers, rawBody }: {
        workspaceId: string;
        identifier: string;
        event: unknown;
        headers: Record<string, unknown>;
        rawBody: Buffer;
    }): Promise<Processed[] | undefined> {
        // Providers try again after the 503 of an adapter that is not loaded, so its events are not lost.
        const adapter = UUID.test(workspaceId) ? await this.#adapters.find(workspaceId, identifier) : undefined;
        if (!adapter?.webhook) return undefined;

        let answer: WebhookResult | WebhookResult[] | null;
        try {
            // The adapter may call its provider, and a provider that does not answer must not keep the request open.
            answer = await withTimeout(adapter.webhook(event, headers, rawBody), WEBHOOK_TIMEOUT_MS, 'The adapter did not answer in time');
        } catch (error) {
            // The message of the adapter can have details of the account, so only the log has it.
            this.#logger.warn('Webhook rejected by the adapter', { error, workspaceId, identifier });
            throw new HttpError(400, 'Adapter webhook failed');
        }
        const processed: Processed[] = [];
        for (const result of [answer].flat()) {
            processed.push(await this.#process({ result, workspaceId, identifier, event }));
        }
        return processed;
    }

    /** Applies the results that arrived before the worker saved that their message was sent. */
    async applyEarly(): Promise<void> {
        await this.#early.apply(async (event, client) => { await this.#apply(event, client); });
    }

    async #process({ result, workspaceId, identifier, event }: {
        result: WebhookResult | null;
        workspaceId: string;
        identifier: string;
        event: unknown;
    }): Promise<Processed> {
        if (!result?.messageId) return { status: 'ignored', reason: 'no_id_from_adapter' };
        const messageId = String(result.messageId);
        const adapterStatus = String(result.status);
        const found: ProviderEvent = {
            workspaceId, identifier, adapterStatus, event, messageIdHash: hashProviderMessage({ workspaceId, identifier, messageId })
        };
        const isKnown = await this.#apply(found) || await this.#applyLater(found);
        return isKnown ? { status: 'ok', adapter_status: adapterStatus, messageId } : { status: 'ignored', reason: 'not_found', messageId };
    }

    async #applyLater(event: ProviderEvent): Promise<boolean> {
        const answer = await this.#early.save(event);
        // The worker saved the send after the first look.
        return answer === 'sent' ? this.#apply(event) : answer === 'saved';
    }

    /** Returns false if no message was sent with that ID. */
    async #apply({ workspaceId, identifier, messageIdHash, adapterStatus, event }: ProviderEvent, database: Pool | PoolClient = this.#pool): Promise<boolean> {
        const outcome = OUTCOMES.get(adapterStatus);
        const { rows: [job] } = await database.query<{ recipient: string | null }>(APPLY, [
            messageIdHash, workspaceId, identifier,
            outcome?.status ?? null, outcome?.keeps ?? [], outcome?.event ?? 'webhook_event',
            outcome?.isFailure ? `Webhook: ${adapterStatus}` : null,
            { webhook_event: event, adapter_status: adapterStatus, is_success: outcome === DELIVERED }
        ]);
        if (!job) return false;
        this.#activity.mark(workspaceId);
        if (outcome === REJECTED && job.recipient) await this.#suppression.add(job.recipient);
        return true;
    }
}
