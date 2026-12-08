import type { Logger } from './logger.ts';

/** PostgreSQL accepts signals of less than 8,000 bytes, and each ID needs 39. */
const MAX_IDS_PER_SIGNAL = 200;

interface Database {
    query(sql: string, values: unknown[]): Promise<unknown>;
}

/**
 * Tells the backends which workspaces have changes in their queue, so the open dashboards can show them.
 * PostgreSQL saves the transactions with a signal one by one, so there is one for many messages and not one for each.
 */
export class QueueActivity {
    readonly #database: Database;
    readonly #logger: Logger;
    readonly #delayMs: number;
    #workspaceIds = new Set<string>();
    #timer: NodeJS.Timeout | undefined;

    constructor({ database, logger, delayMs = 1_000 }: { database: Database; logger: Logger; delayMs?: number }) {
        this.#database = database;
        this.#logger = logger;
        this.#delayMs = delayMs;
    }

    /** Call it when the change is already saved. */
    mark(workspaceId: string): void {
        this.#workspaceIds.add(workspaceId);
        this.#timer ??= setTimeout(() => void this.flush(), this.#delayMs).unref();
    }

    async flush(): Promise<void> {
        clearTimeout(this.#timer);
        this.#timer = undefined;
        const ids = [...this.#workspaceIds];
        this.#workspaceIds = new Set();
        try {
            for (let start = 0; start < ids.length; start += MAX_IDS_PER_SIGNAL) {
                await this.#database.query("SELECT pg_notify('queue_activity', $1)", [JSON.stringify(ids.slice(start, start + MAX_IDS_PER_SIGNAL))]);
            }
        } catch (error) {
            // The dashboards show the change a bit later.
            this.#logger.warn('Queue activity not announced', { error });
        }
    }
}
