/** There is too much work waiting. The item was not processed, so it is safe to try again. */
export class BusyError extends Error {}

interface Waiting<Item, Result> {
    item: Item;
    weight: number;
    since: number;
    resolve: (result: Result) => void;
    reject: (error: unknown) => void;
}

/**
 * Groups simultaneous calls in one operation. With little traffic a call runs at once and alone.
 * With a lot, the calls that arrive while others run form the next group, so the groups grow with the load.
 */
export class Batcher<Item, Result> {
    #waiting: Waiting<Item, Result>[] = [];
    #waitingWeight = 0;
    #running = 0;
    #scheduled = false;
    readonly #run: (items: Item[]) => Promise<PromiseSettledResult<Result>[]>;
    readonly #weigh: (item: Item) => number;
    readonly #maxWeight: number;
    readonly #maxItems: number;
    readonly #concurrency: number;
    readonly #maxWaiting: number;
    readonly #maxWaitingWeight: number;
    readonly #maxWaitMs: number;

    /** @param run Returns one result for each item, in the same order. If it throws, every item fails. */
    constructor({
        run, weigh = () => 0, maxWeight = Infinity, maxItems = 500, concurrency = 2,
        maxWaiting = 5_000, maxWaitingWeight = Infinity, maxWaitMs = 10_000
    }: {
        run: (items: Item[]) => Promise<PromiseSettledResult<Result>[]>;
        weigh?: (item: Item) => number;
        maxWeight?: number;
        maxItems?: number;
        concurrency?: number;
        maxWaiting?: number;
        maxWaitingWeight?: number;
        maxWaitMs?: number;
    }) {
        this.#run = run;
        this.#weigh = weigh;
        this.#maxWeight = maxWeight;
        this.#maxItems = maxItems;
        this.#concurrency = concurrency;
        this.#maxWaiting = maxWaiting;
        this.#maxWaitingWeight = maxWaitingWeight;
        this.#maxWaitMs = maxWaitMs;
    }

    /** Rejects with BusyError if too much is waiting, or if the item waited too long to start. */
    add(item: Item): Promise<Result> {
        const weight = this.#weigh(item);
        const isFull = this.#waiting.length >= this.#maxWaiting || this.#waitingWeight + weight > this.#maxWaitingWeight;
        if (isFull && this.#waiting.length > 0) return Promise.reject(new BusyError('Too much work is waiting'));

        return new Promise((resolve, reject) => {
            this.#waiting.push({ item, weight, since: Date.now(), resolve, reject });
            this.#waitingWeight += weight;
            if (this.#scheduled) return;
            this.#scheduled = true;
            setImmediate(() => {
                this.#scheduled = false;
                this.#start();
            });
        });
    }

    #start(): void {
        this.#rejectOld();
        while (this.#running < this.#concurrency && this.#waiting.length > 0) {
            this.#running++;
            void this.#process(this.#takeGroup()).finally(() => {
                this.#running--;
                this.#start();
            });
        }
    }

    /** One item can weigh more than the maximum. Then it goes alone. */
    #takeGroup(): Waiting<Item, Result>[] {
        let weight = 0;
        let count = 0;
        for (const waiting of this.#waiting) {
            weight += waiting.weight;
            if (count > 0 && (weight > this.#maxWeight || count >= this.#maxItems)) break;
            count++;
        }
        return this.#take(count);
    }

    #rejectOld(): void {
        const limit = Date.now() - this.#maxWaitMs;
        const firstRecent = this.#waiting.findIndex(({ since }) => since >= limit);
        for (const { reject } of this.#take(firstRecent < 0 ? this.#waiting.length : firstRecent)) {
            reject(new BusyError('The work waited too long to start'));
        }
    }

    #take(count: number): Waiting<Item, Result>[] {
        const taken = this.#waiting.splice(0, count);
        for (const { weight } of taken) this.#waitingWeight -= weight;
        return taken;
    }

    async #process(group: Waiting<Item, Result>[]): Promise<void> {
        try {
            const results = await this.#run(group.map(({ item }) => item));
            group.forEach(({ resolve, reject }, index) => {
                const result = results[index];
                if (result?.status === 'fulfilled') resolve(result.value);
                else reject(result?.reason ?? new Error('The group returned no result for this item'));
            });
        } catch (error) {
            for (const { reject } of group) reject(error);
        }
    }
}
