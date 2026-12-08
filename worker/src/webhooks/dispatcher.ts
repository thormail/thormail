import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '@thormail/shared/logger';
import { signBody } from './signature.ts';
import type { Delivery, StatusEventStore } from './status-events.ts';

const IDLE_DELAY_MS = 1_000;
const ERROR_DELAY_MS = 10_000;
/** With very many addresses that are down, looking for work is slow. It then uses at most this part of the time of one connection. */
const MAX_SEARCH_SHARE = 0.1;
const MAX_REQUESTS = 5;
/** So the slow applications of one workspace never use all of them. */
const MAX_REQUESTS_PER_WORKSPACE = 2;

/** Sends the body and returns the HTTP status. It must end by itself. */
export type Post = (url: string, content: { body: string; headers: Record<string, string> }) => Promise<number>;

/** Tells the applications the status of their messages. It has its own requests, so it never takes the place of a message. */
export class StatusDispatcher {
    readonly #store: StatusEventStore;
    readonly #post: Post;
    readonly #logger: Logger;
    readonly #stopping = new AbortController();

    constructor({ store, post, logger }: { store: StatusEventStore; post: Post; logger: Logger }) {
        this.#store = store;
        this.#post = post;
        this.#logger = logger;
    }

    /** Ends after stop(), when the open requests are finished. It never throws: without it, the messages are still sent. */
    async run(): Promise<void> {
        const sending = new Map<Promise<void>, string>();
        while (!this.#stopping.signal.aborted) {
            try {
                if (sending.size >= MAX_REQUESTS) await Promise.race(sending.keys());
                const startedAt = performance.now();
                const delivery = await this.#store.claim(busyWorkspaces([...sending.values()]));
                const searchMs = performance.now() - startedAt;
                if (!delivery) {
                    // The end of a request frees its destination, which can have more events.
                    if (searchMs < IDLE_DELAY_MS * MAX_SEARCH_SHARE) await Promise.race([this.#pause(IDLE_DELAY_MS), ...sending.keys()]);
                    else await this.#pause(searchMs / MAX_SEARCH_SHARE);
                    continue;
                }
                const task = this.#send(delivery).finally(() => sending.delete(task));
                sending.set(task, delivery.workspaceId);
            } catch (error) {
                // For example, a worker that was updated before the backend created the tables.
                this.#logger.error('The status events cannot be read', { error });
                await this.#pause(ERROR_DELAY_MS);
            }
        }
        await Promise.all(sending.keys());
    }

    stop(): void {
        this.#stopping.abort();
    }

    async #send(delivery: Delivery): Promise<void> {
        const { workspaceId, url, apiKey, events } = delivery;
        // The address can have a secret of the application, so the log only has its name.
        const details = { workspaceId, host: URL.parse(url)?.host, events: events.length };
        try {
            const body = JSON.stringify({ workspaceId, events });
            const problem = await this.#post(url, { body, headers: { 'x-thormail-signature': signBody(body, apiKey) } }).then(
                status => status >= 200 && status < 300 ? undefined : `It answered ${status}`,
                (error: unknown) => error instanceof Error ? error.message : String(error)
            );
            if (problem === undefined) await this.#store.received(delivery);
            else this.#logger.warn('Status webhook not received', { ...details, problem, failures: await this.#store.notReceived(delivery) });
        } catch (error) {
            // The claim ends by itself, and the events are sent again.
            this.#logger.error('The result of a status webhook was not saved', { ...details, error });
        }
    }

    async #pause(durationMs: number): Promise<void> {
        await sleep(durationMs, undefined, { signal: this.#stopping.signal }).catch(() => undefined);
    }
}

function busyWorkspaces(workspaceIds: string[]): string[] {
    const counts = Map.groupBy(workspaceIds, id => id);
    return [...counts].filter(([, used]) => used.length >= MAX_REQUESTS_PER_WORKSPACE).map(([id]) => id);
}
