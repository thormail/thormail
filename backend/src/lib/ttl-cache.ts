interface Entry<Value> {
    value: Promise<Value | undefined>;
    expiresAt: number;
}

/**
 * Keeps loaded values in memory for a limited time. Simultaneous requests for a key share one load.
 * Missing values and errors are not kept.
 */
export class TtlCache<Value> {
    readonly #entries = new Map<string, Entry<Value>>();
    readonly #load: (key: string) => Promise<Value | undefined>;
    readonly #ttlMs: number;
    readonly #maxEntries: number;

    constructor({ load, ttlMs = 60_000, maxEntries = 1_000 }: {
        load: (key: string) => Promise<Value | undefined>;
        ttlMs?: number;
        maxEntries?: number;
    }) {
        this.#load = load;
        this.#ttlMs = ttlMs;
        this.#maxEntries = maxEntries;
    }

    async get(key: string): Promise<Value | undefined> {
        const current = this.#entries.get(key);
        if (current && current.expiresAt > Date.now()) return current.value;

        const entry: Entry<Value> = { value: this.#load(key), expiresAt: Date.now() + this.#ttlMs };
        this.#entries.delete(key);
        this.#entries.set(key, entry);
        const oldest = this.#entries.keys().next();
        if (this.#entries.size > this.#maxEntries && !oldest.done) this.#entries.delete(oldest.value);

        let value: Value | undefined;
        try {
            value = await entry.value;
            return value;
        } finally {
            if (value === undefined && this.#entries.get(key) === entry) this.#entries.delete(key);
        }
    }

    delete(key: string): void {
        this.#entries.delete(key);
    }

    /** Deletes every value whose key starts with this text. */
    deleteGroup(prefix: string): void {
        for (const key of this.#entries.keys()) {
            if (key.startsWith(prefix)) this.#entries.delete(key);
        }
    }
}
