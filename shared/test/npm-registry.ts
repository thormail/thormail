import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

interface Published {
    manifest: Record<string, unknown>;
    publisher: string;
    provenance: string | undefined;
    tarball: Buffer;
}

export interface PublishOptions {
    /** Account that publishes the package. */
    publisher?: string;
    /** The repository whose GitHub Actions publish it with trusted publishing. Then the publisher is "GitHub Actions". */
    provenance?: string;
    manifest?: Record<string, unknown>;
    files?: Record<string, string>;
}

/** A local npm registry with the packages of a test. @param host Address of this computer for the ones that use it. */
export async function startNpmRegistry(host = '127.0.0.1') {
    const folder = await mkdtemp(join(tmpdir(), 'npm-registry-'));
    const packages = new Map<string, Map<string, Published>>();
    const advisories: Record<string, { title: string; severity: string }[]> = {};

    const user = ({ publisher, provenance }: Published) =>
        provenance ? { name: 'GitHub Actions', trustedPublisher: { id: 'github' } } : { name: publisher };
    // What the registry answers for a version published with provenance: a signed statement of where it was built.
    const attestations = ({ provenance }: Published) => ({
        attestations: provenance ? [{
            predicateType: 'https://slsa.dev/provenance/v1',
            bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify({
                predicate: { buildDefinition: { externalParameters: { workflow: { repository: provenance, path: '.github/workflows/release.yml' } } } }
            })).toString('base64') } }
        }] : []
    });
    const describe = (name: string, versions: Map<string, Published>) => ({
        name,
        description: `The ${name} package`,
        'dist-tags': { latest: [...versions.keys()].at(-1) },
        time: Object.fromEntries([...versions.keys()].map(version => [version, new Date().toISOString()])),
        versions: Object.fromEntries([...versions].map(([version, published]) =>
            [version, { ...published.manifest, _npmUser: user(published), dist: { tarball: `${url}/${name}/-/${version}.tgz` } }]))
    });
    const search = () => ({
        objects: [...packages].map(([name, versions]) => {
            const [version, published] = [...versions].at(-1)!;
            const { name: username, ...trusted } = user(published);
            return { package: { name, version, description: `The ${name} package`, publisher: { username, ...trusted } } };
        })
    });

    const server = createServer((request, response) => {
        const path = decodeURIComponent(request.url ?? '').slice(1);
        const answer = (body: unknown) => response.setHeader('content-type', 'application/json').end(JSON.stringify(body));
        if (path.startsWith('-/v1/search')) return answer(search());
        if (path.startsWith('-/npm/v1/security/advisories')) return answer(advisories);
        if (path.startsWith('-/npm/v1/attestations/')) {
            const [, name = '', version = ''] = /^-\/npm\/v1\/attestations\/(.+)@([^@]+)$/.exec(path) ?? [];
            const published = packages.get(name)?.get(version);
            return published?.provenance ? answer(attestations(published)) : response.writeHead(404).end('{}');
        }
        if (path.endsWith('/latest')) {
            const latest = [...packages.get(path.slice(0, -'/latest'.length))?.values() ?? []].at(-1);
            return latest ? answer(latest.manifest) : response.writeHead(404).end('{}');
        }
        const [name = '', file] = path.split('/-/');
        const versions = packages.get(name);
        if (!versions) return response.writeHead(404).end('{}');
        return file ? response.end(versions.get(file.replace('.tgz', ''))?.tarball) : answer(describe(name, versions));
    });
    await new Promise<void>(resolve => { server.listen(0, host, resolve); });
    const url = `http://${host}:${(server.address() as AddressInfo).port}`;

    return {
        url,
        advisories,
        close: () => { server.close(); },
        async publish(name: string, version: string, code: string, { publisher = 'someone', provenance, manifest = {}, files = {} }: PublishOptions = {}): Promise<void> {
            const source = join(folder, `${name}-${version}`);
            const fullManifest = { name, version, type: 'module', main: 'index.js', ...manifest };
            const content = { 'index.js': code, 'package.json': JSON.stringify(fullManifest), ...files };
            for (const [path, text] of Object.entries(content)) {
                await mkdir(dirname(join(source, 'package', path)), { recursive: true });
                await writeFile(join(source, 'package', path), text);
            }
            await promisify(execFile)('tar', ['-czf', 'package.tgz', 'package'], { cwd: source });
            const versions = packages.get(name) ?? new Map<string, Published>();
            packages.set(name, versions.set(version, { manifest: fullManifest, publisher, provenance, tarball: await readFile(join(source, 'package.tgz')) }));
        }
    };
}
