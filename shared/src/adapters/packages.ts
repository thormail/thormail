import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { AdapterClass } from './types.ts';

const run = promisify(execFile);

// No `_`: the copies of an adapter are named `key_2`, so another package could take their place.
const PACKAGE_NAME = /^thormail-adapter-[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.+-]+)?$/;
const MAX_PACKAGE_NAME_LENGTH = 214;
const LOAD_TIMEOUT_MS = 5_000;
const NPM_TIMEOUT_MS = 120_000;
const TEMPORARY_PREFIX = '.installing-';
/** Much longer than an installation, so a folder that another process is using is never deleted. */
const TEMPORARY_MAX_AGE_MS = 60 * 60_000;
const NPM_MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

/** The adapter did not finish loading in time. It may work later. */
export class LoadTimeoutError extends Error {}

export interface PackageManifest {
    name: string;
    version: string;
    author?: string | { name?: string };
    license?: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
}

/** One exact version of an adapter. */
export interface AdapterPackage {
    packageName: string;
    version: string;
}

export const isAdapterPackageName = (name: string): boolean =>
    name.length <= MAX_PACKAGE_NAME_LENGTH && PACKAGE_NAME.test(name);

/** The name and the version become folder names and npm arguments, so only known characters are accepted. */
function assertAdapterPackage({ packageName, version }: AdapterPackage): void {
    if (!isAdapterPackageName(packageName)) throw new Error('Invalid adapter package name');
    if (!VERSION.test(version)) throw new Error('Invalid adapter package version');
}

function assertAdapterClass(value: unknown): asserts value is AdapterClass {
    if (typeof value !== 'function') throw new Error('The default export is not a class');
    const candidate = value as Partial<AdapterClass>;
    if (typeof candidate.getMetadata !== 'function') throw new Error('getMetadata() is missing');
    if (typeof candidate.getConfigSchema !== 'function') throw new Error('getConfigSchema() is missing');
    if (!candidate.getMetadata()?.name) throw new Error('getMetadata() returns no name');
    if (!Array.isArray(candidate.getConfigSchema())) throw new Error('getConfigSchema() does not return a list');
}

/**
 * The adapters on disk, each version in its own folder: `<folder>/<package>/<version>`.
 * A new version is new code for Node.js, so it can be loaded without a restart.
 */
export class AdapterPackages {
    readonly #folder: string;

    constructor(folder: string) {
        this.#folder = folder;
    }

    /** Installs the package if it is not there. Several processes can share the folder. */
    async install(adapter: AdapterPackage, registry: string): Promise<void> {
        const target = this.#path(adapter);
        if (await exists(target)) return;

        const temporary = join(this.#folder, `${TEMPORARY_PREFIX}${randomUUID()}`);
        await mkdir(temporary, { recursive: true });
        try {
            await writeFile(join(temporary, 'package.json'), '{"private":true}');
            // No shell, so no argument can become a command. Adapters do not need install scripts.
            await run('npm', [
                'install', `${adapter.packageName}@${adapter.version}`, '--registry', registry,
                '--ignore-scripts', '--omit=dev', '--legacy-peer-deps', '--no-audit', '--no-fund'
            ], { cwd: temporary, timeout: NPM_TIMEOUT_MS, maxBuffer: NPM_MAX_OUTPUT_BYTES });

            // The folder appears complete or not at all.
            await mkdir(join(this.#folder, adapter.packageName), { recursive: true });
            await rename(temporary, target);
        } catch (error) {
            if (!await exists(target)) throw error; // Otherwise another process installed it first.
        } finally {
            await rm(temporary, { recursive: true, force: true });
        }
    }

    /** Where the files of the package itself are. */
    sourceFolder(adapter: AdapterPackage): string {
        return join(this.#path(adapter), 'node_modules', adapter.packageName);
    }

    /** The `package.json` of every package that came with the adapter, including its own. */
    async manifests(adapter: AdapterPackage): Promise<PackageManifest[]> {
        const root = join(this.#path(adapter), 'node_modules');
        const entries = await readdir(root, { recursive: true });
        const files = entries.filter(path => /(^|node_modules\/)(@[^/]+\/)?[^/@.][^/]*\/package\.json$/.test(path));
        return Promise.all(files.map(async file => JSON.parse(await readFile(join(root, file), 'utf8')) as PackageManifest));
    }

    async remove(adapter: AdapterPackage): Promise<void> {
        await rm(this.#path(adapter), { recursive: true, force: true });
    }

    /** Loads an installed adapter and checks that it has the required interface. */
    async load(adapter: AdapterPackage): Promise<AdapterClass> {
        const entry = createRequire(join(this.#path(adapter), 'package.json')).resolve(adapter.packageName);
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new LoadTimeoutError(`Loading took more than ${LOAD_TIMEOUT_MS} ms`)), LOAD_TIMEOUT_MS);
        });
        try {
            const module = await Promise.race([import(pathToFileURL(entry).href) as Promise<{ default?: unknown }>, timeout]);
            assertAdapterClass(module.default);
            return module.default;
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Deletes the other versions and the installations that were interrupted.
     * Only for the start, because loaded code can still read its files.
     */
    async removeOthers(keep: AdapterPackage[]): Promise<void> {
        const wanted = new Set(keep.map(adapter => this.#path(adapter)));
        for (const packageName of await list(this.#folder)) {
            if (packageName.startsWith(TEMPORARY_PREFIX)) {
                const path = join(this.#folder, packageName);
                const age = Date.now() - await stat(path).then(({ mtimeMs }) => mtimeMs, () => Date.now());
                if (age > TEMPORARY_MAX_AGE_MS) await rm(path, { recursive: true, force: true });
            }
            if (!PACKAGE_NAME.test(packageName)) continue;
            for (const version of await list(join(this.#folder, packageName))) {
                const path = join(this.#folder, packageName, version);
                if (!wanted.has(path)) await rm(path, { recursive: true, force: true });
            }
        }
    }

    #path(adapter: AdapterPackage): string {
        assertAdapterPackage(adapter);
        return join(this.#folder, adapter.packageName, adapter.version);
    }
}

const exists = (path: string) => access(path).then(() => true, () => false);

async function list(folder: string): Promise<string[]> {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    return entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
}
