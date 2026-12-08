import type { Logger } from '@thormail/shared/logger';

/** Repeats tasks. A task never runs twice at the same time, and one that fails runs again the next time. */
export class Scheduler {
    readonly #logger: Logger;
    readonly #timers = new Set<NodeJS.Timeout>();
    readonly #running = new Set<Promise<void>>();
    #isStopped = false;

    constructor(logger: Logger) {
        this.#logger = logger;
    }

    /** The first time is now. */
    every(seconds: number, name: string, task: () => Promise<unknown>): void {
        const run = async () => {
            try {
                await task();
            } catch (error) {
                this.#logger.error('Scheduled task failed', { error, task: name });
            }
            if (this.#isStopped) return;
            const timer = setTimeout(() => {
                this.#timers.delete(timer);
                start();
            }, seconds * 1000);
            this.#timers.add(timer);
        };
        const start = () => {
            const running = run().finally(() => this.#running.delete(running));
            this.#running.add(running);
        };
        start();
    }

    /** Starts nothing more, and waits for the tasks that are running. */
    async stop(): Promise<void> {
        this.#isStopped = true;
        for (const timer of this.#timers) clearTimeout(timer);
        await Promise.all(this.#running);
    }
}
