import type { AdapterRegistry } from '@thormail/shared/adapters/registry';
import type { Adapter } from '@thormail/shared/adapters/types';
import type { CredentialsCipher } from '@thormail/shared/credentials';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';

/** The signals normally refresh the cache. This limit covers the ones lost while reconnecting. */
const CACHE_MS = 5 * 60_000;
const QUOTA_RECHECK_MS = 60_000;

export interface ConfiguredAdapter {
    configId: string;
    workspaceId: string;
    identifier: string;
    type: string | undefined;
    priority: number;
    health: number;
    /** 0 means no limit. */
    monthlyQuota: number;
    adapter: Adapter;
}

interface ConfigRow {
    id: string;
    workspace_id: string;
    identifier: string;
    priority: number | null;
    health_score: number | null;
    monthly_quota: number | null;
    credentials_enc: string;
}

/** The adapters that each workspace has configured, ready to send, and which ones must wait. */
export class AdapterDirectory {
    readonly #pool: Pool;
    readonly #registry: AdapterRegistry;
    readonly #cipher: CredentialsCipher;
    readonly #logger: Logger;
    readonly #cache = new Map<string, { adapters: Promise<ConfiguredAdapter[]>; expiresAt: number }>();
    /** Configuration ID to the time when the adapter can be used again. */
    readonly #blockedUntil = new Map<string, { workspaceId: string; time: number }>();

    constructor({ pool, registry, cipher, logger }: {
        pool: Pool;
        registry: AdapterRegistry;
        cipher: CredentialsCipher;
        logger: Logger;
    }) {
        this.#pool = pool;
        this.#registry = registry;
        this.#cipher = cipher;
        this.#logger = logger;
    }

    /** Workspaces with at least one adapter that can send now. */
    async readyWorkspaces(): Promise<string[]> {
        const { rows } = await this.#pool.query<{ workspace_id: string }>(
            'SELECT DISTINCT workspace_id FROM email_providers_config WHERE is_active'
        );
        const ready = await Promise.all(rows.map(async ({ workspace_id: id }) =>
            (await this.get(id)).some(adapter => this.waitMs(adapter) === 0) ? id : undefined));
        return ready.filter(id => id !== undefined);
    }

    async get(workspaceId: string): Promise<ConfiguredAdapter[]> {
        const cached = this.#cache.get(workspaceId);
        if (cached && cached.expiresAt > Date.now()) return cached.adapters;

        const entry = { adapters: this.#load(workspaceId), expiresAt: Date.now() + CACHE_MS };
        this.#cache.set(workspaceId, entry);
        try {
            return await entry.adapters;
        } catch (error) {
            if (this.#cache.get(workspaceId) === entry) this.#cache.delete(workspaceId);
            throw error;
        }
    }

    /** @param settingsChanged The user changed something, so the reason to wait may be gone. */
    refresh(workspaceId: string, settingsChanged: boolean): void {
        this.#cache.delete(workspaceId);
        if (!settingsChanged) return;
        for (const [configId, blocked] of this.#blockedUntil) {
            if (blocked.workspaceId === workspaceId) this.#blockedUntil.delete(configId);
        }
    }

    /** The code of the adapters changed. */
    refreshAll(): void {
        this.#cache.clear();
    }

    pause(adapter: ConfiguredAdapter, durationMs: number): void {
        const time = Math.max(Date.now() + durationMs, this.#blockedUntil.get(adapter.configId)?.time ?? 0);
        this.#blockedUntil.set(adapter.configId, { workspaceId: adapter.workspaceId, time });
    }

    pauseForQuota(adapter: ConfiguredAdapter): void {
        this.pause(adapter, QUOTA_RECHECK_MS);
    }

    /** Milliseconds until the adapter can be used. 0 means now. */
    waitMs(adapter: ConfiguredAdapter): number {
        const blocked = this.#blockedUntil.get(adapter.configId);
        if (!blocked) return 0;
        const wait = blocked.time - Date.now();
        if (wait > 0) return wait;
        this.#blockedUntil.delete(adapter.configId);
        return 0;
    }

    get pausedCount(): number {
        return this.#blockedUntil.size;
    }

    get workspaceCount(): number {
        return this.#cache.size;
    }

    async #load(workspaceId: string): Promise<ConfiguredAdapter[]> {
        const { rows } = await this.#pool.query<ConfigRow>(`
            SELECT id, workspace_id, identifier, priority, health_score, monthly_quota, credentials_enc
            FROM email_providers_config
            WHERE workspace_id = $1 AND is_active
        `, [workspaceId]);
        return rows.map(row => this.#create(row)).filter(adapter => adapter !== undefined);
    }

    /** One broken configuration must not stop the other adapters of the workspace. */
    #create(row: ConfigRow): ConfiguredAdapter | undefined {
        try {
            const AdapterClass = this.#registry.find(row.identifier);
            if (!AdapterClass) throw new Error('The adapter is not installed in this worker');
            const credentials = JSON.parse(this.#cipher.decrypt(row.credentials_enc)) as Record<string, unknown>;
            return {
                configId: row.id,
                workspaceId: row.workspace_id,
                identifier: row.identifier,
                type: AdapterClass.getMetadata().type,
                priority: row.priority ?? 0,
                health: row.health_score ?? 100,
                monthlyQuota: row.monthly_quota ?? 0,
                adapter: new AdapterClass(credentials)
            };
        } catch (error) {
            this.#logger.error('Adapter configuration cannot be used', {
                error, workspaceId: row.workspace_id, adapter: row.identifier
            });
            return undefined;
        }
    }
}
