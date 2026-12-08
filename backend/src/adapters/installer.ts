import { type AdapterPackage, type PackageManifest } from '@thormail/shared/adapters/packages';
import { PACKAGE_PREFIX } from '@thormail/shared/adapters/types';
import { adapterIdentifiers, type AdapterRegistry } from '@thormail/shared/adapters/registry';
import type { JsonObject } from '@thormail/shared/json';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import { createSignedToken, readSignedToken } from '../auth/signed-token.ts';
import { HttpError } from '../http/errors.ts';
import type { Check } from './code-review.ts';
import type { NpmClient } from './npm-client.ts';
import { reviewPackage } from './package-review.ts';

const APPROVAL_SECONDS = 60 * 60;

export interface InstalledAdapter {
    id: number;
    packageName: string;
    version: string;
    adapterKey: string;
    metadata: Record<string, unknown>;
    installedAt: Date;
    installedBy: string | null;
    lastUpdated: Date;
    status: string;
    healthStatus: { error?: string; timestamp?: string; security_score?: number } | null;
}

export interface Analysis {
    /** Proves that the server reviewed this exact version. */
    approval: string;
    version: string;
    installedVersion: string | undefined;
    checks: Check[];
    score: number;
}

interface Approval extends AdapterPackage {
    score: number;
}

/**
 * Installs adapters in two steps: analyze() downloads and reviews an exact version, and install() starts to use it.
 * The database keeps the result, and every process follows it with its AdapterRegistry.
 */
export class AdapterInstaller {
    readonly #pool: Pool;
    readonly #npm: NpmClient;
    readonly #registry: AdapterRegistry;
    readonly #logger: Logger;
    readonly #secret: string;

    constructor({ pool, npm, registry, logger, secret }: {
        pool: Pool;
        npm: NpmClient;
        registry: AdapterRegistry;
        logger: Logger;
        secret: string;
    }) {
        this.#pool = pool;
        this.#npm = npm;
        this.#registry = registry;
        this.#logger = logger;
        this.#secret = `${secret}:adapter-approval`; // Never valid as a session.
    }

    async installed(): Promise<InstalledAdapter[]> {
        const { rows } = await this.#pool.query<InstalledAdapter>(`
            SELECT id, package_name AS "packageName", version, adapter_key AS "adapterKey", metadata, installed_at AS "installedAt",
                   installed_by AS "installedBy", last_updated AS "lastUpdated", status, health_status AS "healthStatus"
            FROM installed_modules
            ORDER BY installed_at DESC
        `);
        return rows;
    }

    /** Nothing of the package runs here. */
    async analyze(packageName: string, requestedVersion: string | undefined): Promise<Analysis> {
        const published = await this.#npm.find(packageName, requestedVersion);
        const adapter = { packageName, version: published.version };
        const current = (await this.installed()).find(installed => installed.packageName === packageName);
        const { packages } = this.#registry;

        // Reinstalling repairs the files, unless they are in use.
        if (current?.version !== adapter.version || current.status !== 'active') await packages.remove(adapter);
        try {
            await packages.install(adapter, await this.#registry.npmRegistry());
        } catch (error) {
            this.#logger.error('Adapter not downloaded', { error, ...adapter });
            throw new HttpError(502, 'modules.download_failed');
        }
        const { checks, score } = await reviewPackage({ published, packages, npm: this.#npm });
        const approval = createSignedToken({ ...adapter, score } satisfies Approval, { secret: this.#secret, seconds: APPROVAL_SECONDS });
        return { approval, version: adapter.version, installedVersion: current?.version, checks, score };
    }

    /** @param approval The one that analyze() returned for this package. */
    async install({ packageName, approval, userId }: { packageName: string; approval: string; userId: string }): Promise<AdapterPackage> {
        const approved = this.#readApproval(approval);
        if (approved.packageName !== packageName) throw new HttpError(400, 'modules.not_analyzed');
        const adapter = { packageName, version: approved.version };
        const { packages } = this.#registry;

        // Another instance may have made the analysis.
        await packages.install(adapter, await this.#registry.npmRegistry());
        let metadata: object;
        try {
            metadata = (await packages.load(adapter)).getMetadata();
        } catch (error) {
            this.#logger.warn('Adapter rejected because it cannot be loaded', { error, ...adapter });
            throw new HttpError(400, 'modules.incompatible', { message: error instanceof Error ? error.message : String(error) });
        }
        const author = readAuthor((await packages.manifests(adapter)).find(({ name }) => name === packageName));
        const key = `${author.toLowerCase().replace(/[^a-z0-9]/g, '-')}:${packageName.slice(PACKAGE_PREFIX.length)}`;

        // An update keeps the key, even if the author changes, because the saved configurations use it.
        await this.#pool.query(`
            INSERT INTO installed_modules AS saved (package_name, version, adapter_key, metadata, installed_by, status, health_status)
            VALUES ($1, $2, $3, $4, $5, 'active', jsonb_build_object('security_score', $6::int))
            ON CONFLICT (package_name) DO UPDATE SET
                version = EXCLUDED.version,
                metadata = EXCLUDED.metadata || jsonb_build_object('adapter_key', saved.adapter_key),
                installed_by = EXCLUDED.installed_by,
                status = 'active',
                health_status = EXCLUDED.health_status
        `, [
            packageName, adapter.version, key,
            { ...metadata, author, version: adapter.version, package_name: packageName, adapter_key: key }, userId, approved.score
        ]);
        await this.#registry.sync();
        this.#logger.info('Adapter installed', { ...adapter, userId });
        return adapter;
    }

    /** Also deletes its configuration in every workspace. */
    async uninstall(packageName: string): Promise<{ deletedConfigurations: number }> {
        const current = (await this.installed()).find(installed => installed.packageName === packageName);
        if (!current) throw new HttpError(404, 'modules.not_installed');
        const { rows } = await this.#pool.query<{ count: number }>(`
            WITH configurations AS (
                DELETE FROM email_providers_config WHERE identifier = ANY($2) RETURNING 1
            ), adapter AS (
                DELETE FROM installed_modules WHERE package_name = $1
            )
            SELECT COUNT(*)::int AS count FROM configurations
        `, [packageName, adapterIdentifiers(current.adapterKey)]);
        await this.#registry.sync();
        this.#logger.info('Adapter uninstalled', { packageName });
        return { deletedConfigurations: rows[0]?.count ?? 0 };
    }

    #readApproval(approval: string): Approval {
        const approved = readSignedToken(approval, this.#secret);
        if (!approved) throw new HttpError(400, 'modules.not_analyzed');
        return approved as JsonObject & Approval;
    }
}

function readAuthor(manifest: PackageManifest | undefined): string {
    const author = manifest?.author;
    return (typeof author === 'string' ? author : author?.name) || 'unknown';
}
