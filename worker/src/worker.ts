import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '@thormail/shared/logger';
import type { AdapterDirectory } from './adapters/directory.ts';
import type { Delivery, DeliveryResult } from './delivery/delivery.ts';
import type { Job } from './delivery/job.ts';
import type { JobQueue } from './delivery/queue.ts';
import type { SuppressionFilter } from './delivery/suppression.ts';
import type { Heartbeat } from './node/heartbeat.ts';

const IDLE_DELAY_MS = 1_000;
const ERROR_DELAY_MS = 5_000;
/** A few jobs wait in memory, so each one does not need its own query. The rest stay free for the other workers. */
const JOBS_PER_SLOT = 4;

/** Takes jobs from the queue and delivers several at the same time, until it is stopped. */
export class Worker {
    readonly #queue: JobQueue;
    readonly #suppression: SuppressionFilter;
    readonly #directory: AdapterDirectory;
    readonly #delivery: Delivery;
    readonly #heartbeat: Heartbeat;
    readonly #logger: Logger;
    readonly #batchSize: number;
    readonly #concurrency: number;
    readonly #stopping = new AbortController();

    constructor({ queue, suppression, directory, delivery, heartbeat, logger, batchSize, concurrency }: {
        queue: JobQueue;
        suppression: SuppressionFilter;
        directory: AdapterDirectory;
        delivery: Delivery;
        heartbeat: Heartbeat;
        logger: Logger;
        batchSize: number;
        concurrency: number;
    }) {
        this.#queue = queue;
        this.#suppression = suppression;
        this.#directory = directory;
        this.#delivery = delivery;
        this.#heartbeat = heartbeat;
        this.#logger = logger;
        this.#batchSize = batchSize;
        this.#concurrency = concurrency;
    }

    /** Ends after stop(), when the messages being sent are finished. */
    async run(): Promise<void> {
        const sending = new Set<Promise<void>>();
        while (!this.#stopping.signal.aborted) {
            try {
                const { jobs, claimedAt } = await this.#claim();
                for (const job of jobs) {
                    // A new message starts as soon as another one ends, so a slow provider does not stop the rest.
                    if (sending.size >= this.#concurrency) await Promise.race(sending);
                    const task = (this.#stopping.signal.aborted ? this.#release(job) : this.#process(job, claimedAt))
                        .finally(() => sending.delete(task));
                    sending.add(task);
                }
                if (jobs.length === 0) await this.#pause(IDLE_DELAY_MS);
            } catch (error) {
                this.#logger.error('The queue cannot be read', { error });
                await this.#pause(ERROR_DELAY_MS);
            }
        }
        await Promise.all(sending);
    }

    stop(): void {
        this.#stopping.abort();
    }

    async #pause(durationMs: number): Promise<void> {
        await sleep(durationMs, undefined, { signal: this.#stopping.signal }).catch(() => undefined);
    }

    async #claim(): Promise<{ jobs: Job[]; claimedAt: number }> {
        const workspaceIds = await this.#directory.readyWorkspaces();
        const claimedAt = Date.now();
        if (workspaceIds.length === 0) return { jobs: [], claimedAt };
        const claimed = await this.#queue.claim(workspaceIds, Math.min(this.#batchSize, this.#concurrency * JOBS_PER_SLOT));
        try {
            return { jobs: await this.#suppression.apply(claimed), claimedAt };
        } catch (error) {
            // Without the answer of the list nothing is sent.
            await Promise.all(claimed.map(job => this.#release(job)));
            throw error;
        }
    }

    /** A job that ends with an error stays claimed, and the backend returns it to the queue after 5 minutes. */
    async #process(job: Job, claimedAt: number): Promise<void> {
        let result: DeliveryResult | undefined;
        this.#heartbeat.jobStarted();
        try {
            result = await this.#delivery.deliver(job, claimedAt);
        } catch (error) {
            this.#logger.error('Job not finished', { error, jobId: job.id, workspaceId: job.workspaceId });
        } finally {
            this.#heartbeat.jobEnded(result, job.lagMs);
        }
    }

    async #release(job: Job): Promise<void> {
        try {
            await this.#queue.reschedule(job, { delaySeconds: 0, countAttempt: false });
        } catch (error) {
            this.#logger.error('Job not returned to the queue', { error, jobId: job.id });
        }
    }
}
