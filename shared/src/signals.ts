import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from './logger.ts';

const CHECK_INTERVAL_MS = 30_000;
const RETRY_DELAY_MS = 1_000;
const MAX_RETRY_MS = 60_000;

/** Signals that the database sends with NOTIFY. */
export type DatabaseSignals = {
    adapter_sync: { action: string; package_name: string };
    config_update_signal: { workspace_id: string; settings_changed?: boolean };
    /** Without a workspace, the template is global. */
    template_update: { id?: unknown; workspace_id?: string | null };
    /** The workspaces with changes in their queue. */
    queue_activity: string[];
    routing_rules_update: { workspace_id: string };
    worker_update_signal: { operation: 'created' | 'updated' | 'deleted'; worker: { id: string; hostname: string } };
    workspace_update_signal: { workspace_id: string };
};

/** The part of a `pg` client that is needed here. */
interface SignalClient {
    connect(): Promise<unknown>;
    query(sql: string): Promise<unknown>;
    end(): Promise<void>;
    on(event: 'notification', listener: (message: { channel: string; payload?: string | undefined }) => void): unknown;
    on(event: 'error' | 'end', listener: () => void): unknown;
}

/**
 * Receives what the database sends with NOTIFY, in its own connection. It connects again when the connection is lost,
 * and the signals of that time are lost too, so the caches that use them also need a time limit.
 */
export class SignalListener<Signals extends Record<string, unknown>> {
    readonly #createClient: () => SignalClient;
    readonly #logger: Logger;
    readonly #onLost: () => void;
    readonly #handlers = new Map<string, ((data: never) => void)[]>();
    #client: SignalClient | undefined;
    #check: NodeJS.Timeout | undefined;
    #isClosed = false;

    /**
     * @param createClient Returns a new client that is not connected. Its queries need a time limit, to notice a dead connection.
     * @param onLost Called when the database does not come back in a minute.
     */
    constructor({ createClient, logger, onLost }: { createClient: () => SignalClient; logger: Logger; onLost: () => void }) {
        this.#createClient = createClient;
        this.#logger = logger;
        this.#onLost = onLost;
    }

    /** Call it before connect(). */
    on<Name extends keyof Signals & string>(name: Name, handler: (data: Signals[Name]) => void): void {
        this.#handlers.set(name, [...this.#handlers.get(name) ?? [], handler]);
    }

    async connect(): Promise<void> {
        const client = this.#createClient();
        const lost = () => { void this.#replace(client); };
        client.on('error', lost);
        client.on('end', lost);
        client.on('notification', message => this.#receive(message));
        try {
            await client.connect();
            for (const name of this.#handlers.keys()) await client.query(`LISTEN "${name}"`);
        } catch (error) {
            client.end().catch(() => undefined);
            throw error;
        }
        if (this.#isClosed) return client.end();
        this.#client = client;
        this.#check = setInterval(() => { client.query('SELECT 1').catch(lost); }, CHECK_INTERVAL_MS).unref();
    }

    async close(): Promise<void> {
        this.#isClosed = true;
        clearInterval(this.#check);
        await this.#client?.end();
    }

    #receive({ channel, payload }: { channel: string; payload?: string | undefined }): void {
        try {
            const data = JSON.parse(payload || 'null') as never;
            for (const handler of this.#handlers.get(channel) ?? []) handler(data);
        } catch (error) {
            this.#logger.error('Database signal not processed', { error, channel });
        }
    }

    /** One loss can be announced several times, and only the first one counts. */
    async #replace(client: SignalClient): Promise<void> {
        if (this.#isClosed || client !== this.#client) return;
        this.#client = undefined;
        clearInterval(this.#check);
        client.end().catch(() => undefined);
        this.#logger.warn('Database signals lost. Connecting again');

        const limit = Date.now() + MAX_RETRY_MS;
        while (!this.#isClosed) {
            try {
                await this.connect();
                this.#logger.info('Database signals work again');
                return;
            } catch (error) {
                if (Date.now() >= limit) {
                    this.#logger.error('The database does not come back', { error });
                    this.#onLost();
                    return;
                }
            }
            await sleep(RETRY_DELAY_MS);
        }
    }
}
