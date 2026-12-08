import { isAdapterPackageName } from '@thormail/shared/adapters/packages';
import { HttpError } from '../http/errors.ts';
import { TtlCache } from '../lib/ttl-cache.ts';
import { isOfficialRepository, OFFICIAL_REPOSITORY, sourceRepository } from './provenance.ts';

const TIMEOUT_MS = 15_000;
const SEARCH_CACHE_MS = 5 * 60_000;
const MAX_SEARCH_RESULTS = 250;
/** The provenance of a published version never changes. */
const PROVENANCE_CACHE_MS = 24 * 60 * 60_000;
/**
 * npm accounts of the ThorMail project, for the versions that a person published. The author written in a package
 * proves nothing, because anyone can write it. Versions published by GitHub Actions are checked by their provenance.
 */
const VERIFIED_PUBLISHERS = new Set(['thormail', 'jodacame']);

interface Person {
    name?: string;
    username?: string;
    /** Set when GitHub Actions published the version with npm trusted publishing. */
    trustedPublisher?: { id?: string };
}

interface SearchAnswer {
    objects: {
        package: {
            name: string;
            version: string;
            description?: string;
            author?: Person;
            publisher?: Person;
            keywords?: string[];
            date?: string;
            links?: Record<string, string>;
        };
        score?: { final?: number };
        downloads?: { monthly?: number };
    }[];
}

interface VersionDocument {
    author?: Person;
    license?: string;
    _npmUser?: Person;
}

interface PackageDocument {
    name: string;
    description?: string;
    readme?: string;
    keywords?: string[];
    homepage?: string;
    license?: string;
    repository?: { url?: string };
    maintainers?: Person[];
    time?: Record<string, string>;
    'dist-tags'?: Record<string, string>;
    versions?: Record<string, VersionDocument>;
}

interface Advisory {
    title: string;
    severity: string;
}

/** Reads the adapters that are published in the npm registry. */
export class NpmClient {
    readonly #registry: () => Promise<string>;
    readonly #catalogue = new TtlCache<CatalogueEntry[]>({
        ttlMs: SEARCH_CACHE_MS, maxEntries: 5, load: registry => this.#loadCatalogue(registry)
    });

    readonly #provenance = new TtlCache<string>({
        ttlMs: PROVENANCE_CACHE_MS, maxEntries: 500, load: url => this.#request<unknown>(url).then(sourceRepository)
    });

    constructor(registry: () => Promise<string>) {
        this.#registry = registry;
    }

    /** Every published adapter. The answer can be a few minutes old. */
    async catalogue(): Promise<CatalogueEntry[]> {
        return await this.#catalogue.get(await this.#registry()) ?? [];
    }

    /** @param version An exact version, or a tag such as `latest`. */
    async find(packageName: string, version = 'latest') {
        if (!isAdapterPackageName(packageName)) throw new HttpError(400, 'modules.invalid_package_name');
        const document = await this.#request<PackageDocument>(`${await this.#registry()}/${packageName}`);
        const tags = document['dist-tags'] ?? {};
        const exact = Object.hasOwn(tags, version) ? tags[version] : version;
        const found = exact !== undefined && Object.hasOwn(document.versions ?? {}, exact) ? document.versions?.[exact] : undefined;
        if (!exact || !found) throw new HttpError(404, 'modules.version_not_found');

        const isVerified = await this.#isVerified(packageName, exact, found._npmUser);
        // "GitHub Actions" alone does not say whose workflow it was.
        const publisher = isVerified && found._npmUser?.trustedPublisher ? `GitHub Actions of ${OFFICIAL_REPOSITORY.slice('https://github.com/'.length)}` : found._npmUser?.name;
        return {
            name: packageName,
            version: exact,
            description: document.description,
            readme: document.readme ?? '',
            author: found.author?.name ?? publisher ?? 'Unknown',
            publisher,
            keywords: document.keywords ?? [],
            date: document.time?.[exact],
            links: {
                npm: `https://www.npmjs.com/package/${packageName}`,
                repository: document.repository?.url,
                homepage: document.homepage
            },
            license: found.license ?? document.license,
            maintainers: document.maintainers ?? [],
            isVerified
        };
    }

    /**
     * Known vulnerabilities, by package name. Returns undefined if the registry does not offer them.
     * @throws {HttpError} 502 if the registry does not answer.
     */
    async advisories(versions: Record<string, string[]>): Promise<Record<string, Advisory[]> | undefined> {
        return this.#request<Record<string, Advisory[]>>(`${await this.#registry()}/-/npm/v1/security/advisories/bulk`, versions)
            .catch((error: unknown) => {
                if (error instanceof HttpError && error.status === 404) return undefined;
                throw error;
            });
    }

    async #loadCatalogue(registry: string) {
        const answer = await this.#request<SearchAnswer>(`${registry}/-/v1/search?text=thormail-&size=${MAX_SEARCH_RESULTS}`);
        const adapters = answer.objects.filter(({ package: { name } }) => isAdapterPackageName(name));
        return Promise.all(adapters.map(async found => {
            const { name, version, publisher } = found.package;
            return toCatalogueEntry(found, await this.#isVerified(name, version, publisher && { ...publisher, name: publisher.username }));
        }));
    }

    /** Published by an account of the project, or by GitHub Actions of the official repository. */
    async #isVerified(packageName: string, version: string, publisher: Person | undefined): Promise<boolean> {
        if (publisher?.name !== undefined && VERIFIED_PUBLISHERS.has(publisher.name)) return true;
        if (!publisher?.trustedPublisher) return false;
        const url = `${await this.#registry()}/-/npm/v1/attestations/${packageName}@${encodeURIComponent(version)}`;
        // Without a provenance that can be read, a package is simply not verified: the review says so, and the user decides.
        const repository = await this.#provenance.get(url).catch(() => undefined);
        return isOfficialRepository(repository);
    }

    async #request<Answer>(url: string, body?: object): Promise<Answer> {
        let response: Response;
        try {
            response = await fetch(url, {
                signal: AbortSignal.timeout(TIMEOUT_MS),
                ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
            });
        } catch (error) {
            throw Object.assign(new HttpError(502, 'modules.registry_unavailable'), { cause: error });
        }
        if (response.status === 404) throw new HttpError(404, 'modules.not_found');
        if (!response.ok) throw new HttpError(502, 'modules.registry_unavailable', { message: `The npm registry answered ${response.status}` });
        return await response.json() as Answer;
    }
}

export type PublishedAdapter = Awaited<ReturnType<NpmClient['find']>>;
export type CatalogueEntry = ReturnType<typeof toCatalogueEntry>;

function toCatalogueEntry(
    { package: { name, version, description, author, publisher, keywords, date, links }, score, downloads }: SearchAnswer['objects'][number],
    isVerified: boolean
) {
    return {
        name,
        version,
        description: description ?? '',
        author: author?.name ?? publisher?.username ?? 'Unknown',
        keywords: keywords ?? [],
        date,
        links: links ?? {},
        score: score?.final ?? 0,
        downloads: downloads?.monthly ?? 0,
        isVerified
    };
}
