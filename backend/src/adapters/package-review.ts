import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { AdapterPackages, PackageManifest } from '@thormail/shared/adapters/packages';
import { calculateScore, type Check, reviewCode, type SourceFile, toRisk } from './code-review.ts';
import type { NpmClient, PublishedAdapter } from './npm-client.ts';

const CODE_FILES = new Set(['.js', '.mjs', '.cjs']);
const BINARY_FILES = new Set(['.node', '.exe', '.dll', '.so', '.dylib', '.wasm', '.sh', '.bat']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'];
const OLD_DAYS = 365;

/** Reviews a downloaded package without running it. Its own code is read, and its dependencies are checked by version. */
export async function reviewPackage({ published, packages, npm }: {
    published: PublishedAdapter;
    packages: AdapterPackages;
    npm: NpmClient;
}): Promise<{ checks: Check[]; score: number }> {
    const adapter = { packageName: published.name, version: published.version };
    const manifests = await packages.manifests(adapter);
    const own = manifests.find(({ name }) => name === published.name);
    const checks = [
        reviewPublisher(published),
        reviewAge(published),
        published.license
            ? { name: 'License', status: 'pass', details: published.license } satisfies Check
            : toRisk('License', false, 'The package has no license'),
        await reviewVulnerabilities(manifests, npm),
        ...reviewManifest(own),
        ...await reviewFiles(packages.sourceFolder(adapter))
    ];
    return { checks, score: calculateScore(checks) };
}

function reviewPublisher({ isVerified, publisher }: PublishedAdapter): Check {
    return isVerified
        ? { name: 'Publisher', status: 'pass', details: `Published by the ThorMail project (${publisher})` }
        : toRisk('Publisher', false, `Published by ${publisher ?? 'an unknown npm account'}, which is not the ThorMail project`);
}

function reviewAge({ date }: PublishedAdapter): Check {
    const days = date ? Math.floor((Date.now() - Date.parse(date)) / 86_400_000) : undefined;
    return {
        name: 'Last change',
        status: 'info',
        details: days === undefined ? 'Unknown' : `${days} days ago${days > OLD_DAYS ? '. It may be abandoned' : ''}`
    };
}

async function reviewVulnerabilities(manifests: PackageManifest[], npm: NpmClient): Promise<Check> {
    const versions: Record<string, string[]> = {};
    for (const { name, version } of manifests) (versions[name] ??= []).push(version);
    const advisories = await npm.advisories(versions);
    const name = 'Known vulnerabilities';
    if (!advisories) return { name, status: 'info', details: 'The npm registry does not offer this information' };

    const found = Object.entries(advisories).flatMap(([packageName, list]) => list.map(advisory => ({ packageName, ...advisory })));
    if (found.length === 0) return { name, status: 'pass', details: `None in ${manifests.length} packages` };
    const isSerious = found.some(({ severity }) => severity === 'critical' || severity === 'high');
    return toRisk(name, isSerious, found.map(({ packageName, severity, title }) => `${packageName}: ${title} (${severity})`).join('\n'));
}

function reviewManifest(manifest: PackageManifest | undefined): Check[] {
    const checks: Check[] = [];
    const scripts = INSTALL_SCRIPTS.filter(script => manifest?.scripts?.[script]);
    if (scripts.length > 0) checks.push(toRisk('Install scripts', false, `${scripts.join(', ')}. ThorMail never runs them`));
    const dependencies = Object.keys(manifest?.dependencies ?? {});
    if (dependencies.length > 0) {
        checks.push({
            name: 'Dependencies', status: 'info', details: dependencies.join(', '),
            noticeKey: 'audit_notice_dependencies', metadata: { dependencies }
        });
    }
    return checks;
}

async function reviewFiles(folder: string): Promise<Check[]> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    const paths = entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
    const code: SourceFile[] = [];
    const hidden: string[] = [];
    for (const path of paths) {
        const name = path.slice(folder.length + 1);
        const extension = extname(path).toLowerCase();
        if (BINARY_FILES.has(extension)) hidden.push(name);
        if (!CODE_FILES.has(extension)) continue;
        if ((await stat(path)).size > MAX_FILE_BYTES) hidden.push(name);
        else code.push({ path: name, content: await readFile(path, 'utf8') });
    }
    const checks = reviewCode(code);
    if (hidden.length > 0) checks.push(toRisk('Files that were not reviewed', true, hidden.join(', ')));
    return checks;
}
