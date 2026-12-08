/** What can change in the server while somebody looks at it. The backend sends the same names, except the last three. */
export type Topic = 'queue' | 'adapters' | 'rules' | 'templates' | 'workers' | 'packages' | 'members' | 'settings' | 'suppression';

export interface QueryState<Data> {
    data: Data | undefined;
    /** With data, the last update failed and the data is the previous one. */
    error: unknown;
}

interface Entry {
    state: QueryState<unknown>;
    load: () => Promise<unknown>;
    topics: readonly Topic[];
    listeners: Set<() => void>;
    isStale: boolean;
    isLoading: boolean;
}

const MAX_ENTRIES = 100;
const EMPTY: QueryState<never> = { data: undefined, error: undefined };

/**
 * Keeps the answers of the server that the screens show. An answer is asked again only when the server says that it changed,
 * and only if it is on the screen. While the tab is hidden nothing is asked.
 */
export class QueryCache {
    readonly #entries = new Map<string, Entry>();
    readonly #isVisible: () => boolean;

    constructor(isVisible: () => boolean) {
        this.#isVisible = isVisible;
    }

    read<Data>(key: string): QueryState<Data> {
        return (this.#entries.get(key)?.state ?? EMPTY) as QueryState<Data>;
    }

    /** Starts to show an answer. Returns how to stop. */
    watch(key: string, { load, topics, onChange }: { load: () => Promise<unknown>; topics: readonly Topic[]; onChange: () => void }): () => void {
        const entry = this.#entries.get(key) ?? { state: EMPTY, load, topics, listeners: new Set(), isStale: true, isLoading: false };
        entry.load = load;
        entry.listeners.add(onChange);
        this.#entries.delete(key);
        this.#entries.set(key, entry);
        this.#removeOldest();
        void this.#update(entry);
        return () => {
            entry.listeners.delete(onChange);
            // Nobody follows its changes now.
            if (entry.listeners.size === 0) entry.isStale = true;
        };
    }

    /** @param topics Without it, everything can be old. */
    invalidate(topics?: readonly Topic[]): void {
        for (const entry of this.#entries.values()) {
            if (topics && !entry.topics.some(topic => topics.includes(topic))) continue;
            entry.isStale = true;
            void this.#update(entry);
        }
    }

    /** Asks for what changed while the tab was hidden. */
    resume(): void {
        for (const entry of this.#entries.values()) void this.#update(entry);
    }

    /** Forgets everything, for example when another session starts. */
    clear(): void {
        this.#entries.clear();
    }

    /** One request at a time for each answer. If it changes during the request, it is asked once more. */
    async #update(entry: Entry): Promise<void> {
        if (entry.isLoading) return;
        entry.isLoading = true;
        while (entry.isStale && entry.listeners.size > 0 && this.#isVisible()) {
            entry.isStale = false;
            try {
                entry.state = { data: await entry.load(), error: undefined };
            } catch (error) {
                entry.state = { data: entry.state.data, error };
            }
            for (const listener of entry.listeners) listener();
        }
        entry.isLoading = false;
    }

    #removeOldest(): void {
        for (const [key, { listeners }] of this.#entries) {
            if (this.#entries.size <= MAX_ENTRIES) return;
            if (listeners.size === 0) this.#entries.delete(key);
        }
    }
}
