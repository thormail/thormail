import { withoutFinalSlashes } from '../address.ts';
import type { Logger } from '../logger.ts';
import { type AdapterPackage, AdapterPackages, LoadTimeoutError } from './packages.ts';
import type { AdapterClass } from './types.ts';

export const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org';
/** An installed adapter can be configured several times in a workspace: `key`, `key_2` ... `key_5`. */
const MAX_COPIES = 5;

export const adapterIdentifiers = (adapterKey: string): string[] =>
    Array.from({ length: MAX_COPIES }, (_, index) => index === 0 ? adapterKey : `${adapterKey}_${index + 1}`);

/** The part of a PostgreSQL pool that the registry needs. */
interface Queryable {
    query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

interface InstalledAdapter extends AdapterPackage {
    adapterKey: string;
}

interface LoadedAdapter extends InstalledAdapter {
    adapterClass: AdapterClass;
}

/**
 * The adapters installed from the dashboard, loaded in this process.
 * The database says which ones, and sync() follows it without a restart.
 */
export class AdapterRegistry {
    readonly #database: Queryable;
    readonly packages: AdapterPackages;
    readonly #logger: Logger;
    readonly #npmRegistry: string | undefined;
    #loaded = new Map<string, LoadedAdapter>();
    #syncing: Promise<void> | undefined;
    #syncAgain = false;

    /** @param npmRegistry Used when the dashboard has no registry configured. */
    constructor({ database, folder, logger, npmRegistry }: {
        database: Queryable;
        folder: string;
        logger: Logger;
        npmRegistry?: string | undefined;
    }) {
        this.#database = database;
        this.packages = new AdapterPackages(folder);
        this.#logger = logger;
        this.#npmRegistry = npmRegistry;
    }

    /** Finds the class for an identifier such as `thormail:smtp` or `thormail:smtp_2`. */
    find(identifier: string): AdapterClass | undefined {
        return this.classes().get(identifier);
    }

    /** Every identifier that can be configured now. */
    classes(): Map<string, AdapterClass> {
        return new Map([...this.#loaded.values()].flatMap(({ adapterKey, adapterClass }) =>
            adapterIdentifiers(adapterKey).map(identifier => [identifier, adapterClass] as const)));
    }

    /** Deletes old versions from the disk and loads the current ones. Call it once, before anything else. */
    async start(): Promise<void> {
        await this.packages.removeOthers(await this.#installed());
        await this.sync();
    }

    /**
     * Installs and loads what changed. A package that cannot be downloaded is tried again in the next call,
     * and meanwhile its previous version keeps working.
     */
    async sync(): Promise<void> {
        if (this.#syncing) {
            this.#syncAgain = true; // The change may have arrived after the list was read.
            return this.#syncing;
        }
        this.#syncing = (async () => {
            do {
                this.#syncAgain = false;
                await this.#syncOnce();
            } while (this.#syncAgain);
        })();
        try {
            await this.#syncing;
        } finally {
            this.#syncing = undefined;
        }
    }

    async #syncOnce(): Promise<void> {
        const installed = await this.#installed();
        const npmRegistry = await this.npmRegistry();
        const next = new Map<string, LoadedAdapter>();

        for (const adapter of installed) {
            const { packageName, version } = adapter;
            const current = this.#loaded.get(packageName);
            if (current?.version === version) {
                next.set(packageName, current);
                continue;
            }
            try {
                await this.packages.install(adapter, npmRegistry);
            } catch (error) {
                this.#logger.error('Adapter not installed, it will be tried again', { error, packageName, version });
                if (current) next.set(packageName, current);
                continue;
            }
            try {
                next.set(packageName, { ...adapter, adapterClass: await this.packages.load(adapter) });
                this.#logger.info('Adapter loaded', { packageName, version });
            } catch (error) {
                if (error instanceof LoadTimeoutError) {
                    this.#logger.error('Adapter not loaded, it will be tried again', { error, packageName, version });
                    if (current) next.set(packageName, current);
                    continue;
                }
                this.#logger.error('Adapter disabled because it cannot be loaded', { error, packageName, version });
                await this.#disable(adapter, error);
            }
        }
        this.#loaded = next;
    }

    async #installed(): Promise<InstalledAdapter[]> {
        const { rows } = await this.#database.query(`
            SELECT package_name AS "packageName", version, adapter_key AS "adapterKey"
            FROM installed_modules
            WHERE status = 'active'
            ORDER BY package_name
        `);
        return rows as InstalledAdapter[];
    }

    /** The address in the settings of the dashboard, or the default one. */
    async npmRegistry(): Promise<string> {
        const { rows } = await this.#database.query("SELECT value FROM app_settings WHERE key = 'npm_registry'");
        const value = (rows as { value: unknown }[])[0]?.value;
        const address = typeof value === 'string' && /^https?:$/.test(URL.parse(value)?.protocol ?? '') ? value : this.#npmRegistry ?? DEFAULT_NPM_REGISTRY;
        return withoutFinalSlashes(address);
    }

    /** The code is the same in every process, so it is disabled for all of them. */
    async #disable({ packageName, version }: AdapterPackage, error: unknown): Promise<void> {
        await this.#database.query(`
            UPDATE installed_modules
            SET status = 'corrupted', last_health_check = NOW(),
                health_status = jsonb_build_object('error', $3::text, 'timestamp', NOW()::text, 'auto_disabled', true)
            WHERE package_name = $1 AND version = $2 AND status = 'active'
        `, [packageName, version, error instanceof Error ? error.message : String(error)]);
    }
}
