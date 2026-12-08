/**
 * Where a package was built, from its provenance. The official adapters are published by GitHub Actions of one
 * repository with npm trusted publishing, so their npm user is "GitHub Actions" and only the provenance tells them apart
 * from a package that anybody else publishes in the same way.
 */

/** The repository whose workflows publish the official adapters. */
export const OFFICIAL_REPOSITORY = 'https://github.com/thormail/thormail-ecosystem';

const SLSA_PROVENANCE = 'https://slsa.dev/provenance/v1';

interface Attestation {
    predicateType?: unknown;
    bundle?: { dsseEnvelope?: { payload?: unknown } };
}

interface Statement {
    predicate?: { buildDefinition?: { externalParameters?: { workflow?: { repository?: unknown } } } };
}

/**
 * The repository that built the package, as the answer of `/-/npm/v1/attestations/<name>@<version>` says. The registry
 * checked the signed provenance when the package was published; this reads it and does not check the signature again.
 * @returns The address of the repository, or undefined when the answer has no provenance that can be read.
 */
export function sourceRepository(answer: unknown): string | undefined {
    const attestations = (answer as { attestations?: unknown } | null)?.attestations;
    if (!Array.isArray(attestations)) return undefined;
    for (const attestation of attestations as Attestation[]) {
        const payload = attestation?.bundle?.dsseEnvelope?.payload;
        if (attestation?.predicateType !== SLSA_PROVENANCE || typeof payload !== 'string') continue;
        const repository = parseStatement(payload)?.predicate?.buildDefinition?.externalParameters?.workflow?.repository;
        if (typeof repository === 'string') return repository;
    }
    return undefined;
}

/** GitHub does not care about the case of a repository or a final `.git`, so neither does the comparison. */
export const isOfficialRepository = (repository: string | undefined): boolean =>
    repository !== undefined && repository.replace(/\.git$/, '').toLowerCase() === OFFICIAL_REPOSITORY;

function parseStatement(payload: string): Statement | undefined {
    try {
        return JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) as Statement;
    } catch {
        // A payload that is not JSON is not a provenance that can prove anything.
        return undefined;
    }
}
