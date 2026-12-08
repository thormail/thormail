import type { AdapterRegistry } from '@thormail/shared/adapters/registry';
import type { Adapter } from '@thormail/shared/adapters/types';
import type { CredentialsCipher } from '@thormail/shared/credentials';
import { isObject, type JsonObject } from '@thormail/shared/json';
import type { Pool } from 'pg';
import { HttpError } from '../http/errors.ts';

const TEST_TIMEOUT_MS = 30_000;

export interface AdapterSettings {
    identifier: string;
    /** Without them, the saved ones stay: an admin can change the rest, but not read them. */
    credentials: JsonObject | undefined;
    priority: number;
    isActive: boolean;
    /** 0 means no limit. */
    monthlyQuota: number;
    quotaResetDay: number;
}

type AdapterStatus = 'active' | 'paused' | 'quota_exhausted' | 'degraded';

interface ConfigRow {
    identifier: string;
    priority: number | null;
    credentials_enc: string;
    is_active: boolean | null;
    health_score: number | null;
    monthly_quota: number | null;
    quota_reset_day: number | null;
    quota_usage: number | null;
}

/** The adapters that each workspace has configured, with their encrypted credentials. */
export class ConfiguredAdapters {
    readonly #pool: Pool;
    readonly #registry: AdapterRegistry;
    readonly #cipher: CredentialsCipher;

    constructor({ pool, registry, cipher }: { pool: Pool; registry: AdapterRegistry; cipher: CredentialsCipher }) {
        this.#pool = pool;
        this.#registry = registry;
        this.#cipher = cipher;
    }

    /** Every adapter that can be configured, with the settings of the workspace if it has them. */
    async list(workspaceId: string, { withCredentials }: { withCredentials: boolean }) {
        const { rows } = await this.#pool.query<ConfigRow>(`
            SELECT identifier, priority, credentials_enc, is_active, health_score, monthly_quota, quota_reset_day, quota_usage
            FROM email_providers_config
            WHERE workspace_id = $1
        `, [workspaceId]);
        const saved = new Map(rows.map(row => [row.identifier, row]));
        return [...this.#registry.classes()].map(([identifier, adapterClass]) => {
            const row = saved.get(identifier);
            const credentials = row && this.#decrypt(row.credentials_enc);
            return {
                identifier,
                ...adapterClass.getMetadata(),
                group: `provider_groups.${identifier.replace(/_\d$/, '')}`, // The copies of an adapter go together.
                schema: adapterClass.getConfigSchema(),
                isConfigured: row !== undefined,
                /** The name that the user gave it. It is saved with the credentials, but everybody can see it. */
                customName: typeof credentials?.custom_name === 'string' ? credentials.custom_name.trim() : '',
                credentials: withCredentials ? credentials ?? {} : {},
                priority: row?.priority ?? 0,
                isActive: row?.is_active ?? false,
                healthScore: row?.health_score ?? 100,
                monthlyQuota: row?.monthly_quota ?? 0,
                quotaResetDay: row?.quota_reset_day ?? 1,
                quotaUsage: row?.quota_usage ?? 0
            };
        });
    }

    async isConfigured(workspaceId: string, identifier: string): Promise<boolean> {
        const { rowCount } = await this.#pool.query(
            'SELECT 1 FROM email_providers_config WHERE workspace_id = $1 AND identifier = $2', [workspaceId, identifier]
        );
        return rowCount === 1;
    }

    /** @throws {HttpError} 400 if there are no credentials, neither new nor saved. */
    async save(workspaceId: string, { identifier, credentials, priority, isActive, monthlyQuota, quotaResetDay }: AdapterSettings): Promise<void> {
        const values = [workspaceId, identifier, priority, isActive, monthlyQuota, quotaResetDay];
        if (credentials) {
            await this.#pool.query(`
                INSERT INTO email_providers_config
                    (workspace_id, identifier, priority, is_active, monthly_quota, quota_reset_day, credentials_enc)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT (workspace_id, identifier) DO UPDATE SET
                    priority = EXCLUDED.priority, credentials_enc = EXCLUDED.credentials_enc, is_active = EXCLUDED.is_active,
                    monthly_quota = EXCLUDED.monthly_quota, quota_reset_day = EXCLUDED.quota_reset_day, updated_at = NOW()
            `, [...values, this.#cipher.encrypt(JSON.stringify(credentials))]);
            return;
        }
        const { rowCount } = await this.#pool.query(`
            UPDATE email_providers_config
            SET priority = $3, is_active = $4, monthly_quota = $5, quota_reset_day = $6, updated_at = NOW()
            WHERE workspace_id = $1 AND identifier = $2
        `, values);
        if (!rowCount) throw new HttpError(400, 'Credentials are required');
    }

    async delete(workspaceId: string, identifier: string): Promise<void> {
        await this.#pool.query('DELETE FROM email_providers_config WHERE workspace_id = $1 AND identifier = $2', [workspaceId, identifier]);
    }

    /** Which adapters of the workspace can send now. */
    async status(workspaceId: string) {
        const { rows: adapters } = await this.#pool.query<{ status: AdapterStatus }>(`
            SELECT identifier, is_active, health_score, monthly_quota, quota_usage, priority,
                   CASE
                       WHEN NOT is_active THEN 'paused'
                       WHEN monthly_quota > 0 AND quota_usage >= monthly_quota THEN 'quota_exhausted'
                       WHEN health_score < 50 THEN 'degraded'
                       ELSE 'active'
                   END AS status
            FROM email_providers_config
            WHERE workspace_id = $1
            ORDER BY priority DESC, identifier
        `, [workspaceId]);
        const count = (status: AdapterStatus) => adapters.filter(adapter => adapter.status === status).length;
        const summary = {
            total: adapters.length, active: count('active'), paused: count('paused'),
            quota_exhausted: count('quota_exhausted'), degraded: count('degraded')
        };
        let workspaceStatus = 'healthy';
        if (summary.total === 0) workspaceStatus = 'no_adapters';
        else if (summary.active === 0) workspaceStatus = 'critical';
        else if (summary.degraded > 0 || summary.quota_exhausted > 0) workspaceStatus = 'warning';
        return { adapters, summary, workspaceStatus };
    }

    /** Asks the adapter if these credentials work, without saving them. Without credentials, it tries the saved ones. */
    async test(workspaceId: string, identifier: string, credentials: JsonObject | undefined) {
        const AdapterClass = this.#registry.find(identifier);
        if (!AdapterClass) throw new HttpError(400, `Unsupported provider type: ${identifier}`);
        const adapter = credentials ? new AdapterClass(credentials) : await this.find(workspaceId, identifier);
        if (!adapter) throw new HttpError(400, 'Credentials are required');
        if (!adapter.validateConfig) throw new HttpError(400, 'The adapter cannot check its configuration');

        const timeout = AbortSignal.timeout(TEST_TIMEOUT_MS);
        return Promise.race([
            adapter.validateConfig(),
            new Promise<never>((_, reject) => {
                timeout.addEventListener('abort', () => reject(new Error('The adapter did not answer in time')));
            })
        ]);
    }

    /**
     * The adapter of a workspace, ready to use. A disabled one also counts: its provider still reports old messages.
     * Returns undefined if the workspace does not have it.
     * @throws {HttpError} 503 if the workspace has it but it cannot be used now, for example while it downloads.
     */
    async find(workspaceId: string, identifier: string): Promise<Adapter | undefined> {
        const { rows: [row] } = await this.#pool.query<{ credentials_enc: string }>(
            'SELECT credentials_enc FROM email_providers_config WHERE workspace_id = $1 AND identifier = $2', [workspaceId, identifier]
        );
        if (!row) return undefined;
        const AdapterClass = this.#registry.find(identifier);
        const credentials = this.#decrypt(row.credentials_enc);
        if (!AdapterClass || !credentials) {
            throw new HttpError(503, AdapterClass ? 'The credentials of the adapter cannot be read' : 'The adapter is not loaded', { code: 'busy' });
        }
        return new AdapterClass(credentials);
    }

    /** Returns undefined if the credentials were saved with another ENCRYPTION_KEY. */
    #decrypt(encrypted: string): JsonObject | undefined {
        try {
            const credentials: unknown = JSON.parse(this.#cipher.decrypt(encrypted));
            return isObject(credentials) ? credentials : undefined;
        } catch {
            return undefined;
        }
    }
}
