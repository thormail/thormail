import { hashProviderMessage } from '@thormail/shared/provider-message';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '@thormail/shared/logger';
import type { AdapterDirectory, ConfiguredAdapter } from '../adapters/directory.ts';
import type { QuotaCounter } from '../adapters/quota.ts';
import type { JobLog } from './job-log.ts';
import type { Job } from './job.ts';
import { canSend, rankAdapters, retryDelaySeconds } from './policy.ts';
import type { JobQueue } from './queue.ts';
import { sendWithAdapter, type SendOutcome } from './send.ts';

/** The backend returns a job to the queue after 5 minutes, so the claim is renewed well before. */
const RENEW_CLAIM_AFTER_MS = 60_000;
const NO_ADAPTER_DELAY_SECONDS = 300;
const MIN_DELAY_SECONDS = 5;
const SAVE_RETRY_DELAYS_MS = [200, 1_000, 5_000];

export type DeliveryResult = 'sent' | 'failed' | 'retry' | 'waiting' | 'lost';

interface FailedAttempt {
    adapter: ConfiguredAdapter;
    error: string;
    isTemporary: boolean;
}

/** Sends a job: tries the adapters in order and saves what happened. */
export class Delivery {
    readonly #queue: JobQueue;
    readonly #directory: AdapterDirectory;
    readonly #quota: QuotaCounter;
    readonly #log: JobLog;
    readonly #logger: Logger;
    readonly #maxAttempts: number;

    constructor({ queue, directory, quota, log, logger, maxAttempts }: {
        queue: JobQueue;
        directory: AdapterDirectory;
        quota: QuotaCounter;
        log: JobLog;
        logger: Logger;
        maxAttempts: number;
    }) {
        this.#queue = queue;
        this.#directory = directory;
        this.#quota = quota;
        this.#log = log;
        this.#logger = logger;
        this.#maxAttempts = maxAttempts;
    }

    /** @param claimedAt Local time when the job was claimed, in milliseconds. */
    async deliver(job: Job, claimedAt: number): Promise<DeliveryResult> {
        this.#log.record(job, 'received');
        const configured = await this.#directory.get(job.workspaceId);
        const candidates = job.adapterIdentifier === null
            ? rankAdapters(configured.filter(adapter => canSend(adapter.type, job.payload.type)))
            : configured.filter(adapter => adapter.identifier === job.adapterIdentifier);

        let renewedAt = claimedAt;
        let failure: FailedAttempt | undefined;

        for (const adapter of candidates) {
            if (this.#directory.waitMs(adapter) > 0) continue;
            if (Date.now() - renewedAt > RENEW_CLAIM_AFTER_MS) {
                if (!await this.#queue.renewClaim(job)) return 'lost';
                renewedAt = Date.now();
            }
            if (!await this.#quota.take(adapter)) {
                this.#directory.pauseForQuota(adapter);
                this.#log.record(job, 'quota_exceeded', { adapterIdentifier: adapter.identifier, error: 'Monthly quota exceeded' });
                continue;
            }
            if (failure) {
                this.#log.record(job, 'failover', { adapterIdentifier: failure.adapter.identifier, error: failure.error });
            }

            const outcome = await this.#send(job, adapter);
            if (outcome.success) {
                await this.#complete(job, adapter, outcome);
                return 'sent';
            }
            failure = { adapter, error: outcome.error, isTemporary: outcome.isTemporary };
            if (!outcome.isTemporary) break;
        }

        return failure ? this.#finishFailed(job, failure) : this.#wait(job, candidates);
    }

    async #send(job: Job, adapter: ConfiguredAdapter): Promise<SendOutcome> {
        const startedAt = performance.now();
        const outcome = await sendWithAdapter(adapter.adapter, job);
        const durationMs = Math.round(performance.now() - startedAt);

        if (outcome.pauseSeconds > 0) this.#directory.pause(adapter, outcome.pauseSeconds * 1000);
        this.#log.record(job, 'attempt', {
            adapterIdentifier: adapter.identifier,
            durationMs,
            ...(outcome.success
                ? { metadata: { is_success: true, id: outcome.providerMessageId } }
                : { error: outcome.error, metadata: { is_success: false, is_temporary: outcome.isTemporary } })
        });
        if (!outcome.success) await this.#quota.giveBack(adapter);
        return outcome;
    }

    async #complete(job: Job, adapter: ConfiguredAdapter, outcome: Extract<SendOutcome, { success: true }>): Promise<void> {
        const id = outcome.providerMessageId;
        const messageIdHash = id === undefined
            ? null
            : hashProviderMessage({ workspaceId: job.workspaceId, identifier: adapter.identifier, messageId: id });
        const result = {
            adapterIdentifier: adapter.identifier,
            messageIdHash,
            response: { id: id ?? null, compiled: outcome.content ?? null }
        };

        // If this is not saved the message is sent again, so it is worth insisting.
        for (const delayMs of SAVE_RETRY_DELAYS_MS) {
            try {
                await this.#queue.complete(job, result);
                this.#log.record(job, 'success', { adapterIdentifier: adapter.identifier });
                return;
            } catch (error) {
                this.#logger.warn('Sent message not saved yet', { error, jobId: job.id });
                await sleep(delayMs);
            }
        }
        await this.#queue.complete(job, result);
        this.#log.record(job, 'success', { adapterIdentifier: adapter.identifier });
    }

    async #finishFailed(job: Job, { adapter, error, isTemporary }: FailedAttempt): Promise<DeliveryResult> {
        const details = { adapterIdentifier: adapter.identifier, metadata: { max_retries: this.#maxAttempts } };
        if (isTemporary && job.attempt < this.#maxAttempts) {
            await this.#queue.reschedule(job, {
                delaySeconds: retryDelaySeconds(job.attempt, this.#maxAttempts),
                countAttempt: true
            });
            this.#log.record(job, 'rescheduled', { ...details, error });
            return 'retry';
        }
        await this.#queue.fail(job, adapter.identifier);
        this.#log.record(job, 'failed_final', {
            ...details,
            error: isTemporary ? `Max retries exceeded. Last error: ${error}` : error
        });
        return 'failed';
    }

    /** No adapter could try. The job waits without using up its attempts. */
    async #wait(job: Job, candidates: ConfiguredAdapter[]): Promise<DeliveryResult> {
        const shortestWaitMs = Math.min(...candidates.map(adapter => this.#directory.waitMs(adapter)));
        const delaySeconds = candidates.length > 0
            ? Math.min(NO_ADAPTER_DELAY_SECONDS, Math.max(MIN_DELAY_SECONDS, shortestWaitMs / 1000))
            : NO_ADAPTER_DELAY_SECONDS;
        await this.#queue.reschedule(job, { delaySeconds, countAttempt: false });

        if (job.adapterIdentifier === null) {
            this.#log.record(job, 'no_active_adapters', { error: 'No adapter can send this message now' });
        } else if (candidates.length === 0) {
            this.#log.record(job, 'provider_not_found', {
                adapterIdentifier: job.adapterIdentifier, error: 'The adapter of this message is not active'
            });
        } else {
            this.#log.record(job, 'provider_paused', {
                adapterIdentifier: job.adapterIdentifier, error: 'The adapter of this message is paused or out of quota'
            });
        }
        return 'waiting';
    }
}
