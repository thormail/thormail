import type { io, Socket } from 'socket.io-client';
import type { QueryCache, Topic } from './query-cache.ts';

/** Without live updates the dashboard asks from time to time. */
const FALLBACK_MS = 30_000;
const RETRY_MS = 10_000;

/** Receives from the server what changed, and tells it to the cache. It is open while there is a session. */
export class LiveConnection {
    readonly #url: string;
    readonly #getToken: () => string | undefined;
    readonly #queries: Pick<QueryCache, 'invalidate'>;
    readonly #load: () => Promise<{ io: typeof io }>;
    readonly #listeners = new Set<() => void>();
    #socket: Socket | undefined;
    #fallback: ReturnType<typeof setInterval> | undefined;
    #isOpen = false;
    #isConnected = false;

    constructor({ url, getToken, queries, load = () => import('socket.io-client') }: {
        url: string;
        getToken: () => string | undefined;
        queries: Pick<QueryCache, 'invalidate'>;
        /** Gets the library. It is not needed to show the first screen. */
        load?: () => Promise<{ io: typeof io }>;
    }) {
        this.#url = url;
        this.#getToken = getToken;
        this.#queries = queries;
        this.#load = load;
    }

    readonly isConnected = (): boolean => this.#isConnected;

    readonly subscribe = (listener: () => void): (() => void) => {
        this.#listeners.add(listener);
        return () => { this.#listeners.delete(listener); };
    };

    async open(): Promise<void> {
        this.#isOpen = true;
        this.#fallback ??= setInterval(() => { if (!this.#isConnected) this.#queries.invalidate(); }, FALLBACK_MS);
        const { io } = await this.#load();
        if (!this.#isOpen || this.#socket) return;
        const socket = io(this.#url, {
            auth: send => send({ token: this.#getToken() }),
            transports: ['websocket', 'polling'],
            tryAllTransports: true
        });
        this.#socket = socket;
        socket.on('changed', (topics: Topic[]) => this.#queries.invalidate(topics));
        socket.on('connect', () => {
            this.#setConnected(true);
            this.#queries.invalidate(); // What happened before is not announced again.
        });
        socket.on('disconnect', () => this.#setConnected(false));
        socket.on('connect_error', () => {
            this.#setConnected(false);
            // The library does not try again when the server answered that it does not accept the connection.
            if (!socket.active) setTimeout(() => { if (this.#socket === socket) socket.connect(); }, RETRY_MS);
        });
    }

    close(): void {
        this.#isOpen = false;
        clearInterval(this.#fallback);
        this.#fallback = undefined;
        this.#socket?.close();
        this.#socket = undefined;
        this.#setConnected(false);
    }

    #setConnected(isConnected: boolean): void {
        if (this.#isConnected === isConnected) return;
        this.#isConnected = isConnected;
        for (const listener of this.#listeners) listener();
    }
}
