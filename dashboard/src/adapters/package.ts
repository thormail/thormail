import { PACKAGE_PREFIX } from '@thormail/shared/adapters/types';
import { type Channel, findChannel } from './channel.ts';
import { findByText } from '../format.ts';

/** An adapter of the npm registry. */
export interface PublishedPackage {
    name: string;
    version: string;
    description: string;
    author: string;
    keywords: string[];
    date?: string;
    links: Record<string, string | undefined>;
    downloads: number;
    /** Published by the ThorMail project. */
    isVerified: boolean;
}

/** An adapter of this installation. All the workspaces share it. */
export interface InstalledPackage {
    packageName: string;
    version: string;
    metadata: { name?: string; description?: string; type?: string };
    author: string;
    isVerified: boolean;
    latestVersion?: string;
    updateAvailable: boolean;
    status: string;
    healthStatus: { error?: string; security_score?: number } | null;
}

export interface Package {
    name: string;
    title: string;
    description: string;
    channel: Channel;
    author: string;
    isVerified: boolean;
    installed: InstalledPackage | undefined;
    published: PublishedPackage | undefined;
}

export interface Check {
    name: string;
    status: 'pass' | 'info' | 'warn' | 'fail';
    details: string;
}

/** What the server found in one exact version, before it is used. */
export interface Report {
    /** Proves to the server that this version was reviewed. */
    tempPath: string;
    oldVersion?: string;
    newVersion: string;
    finalScore: number;
    auditLog: Check[];
}


/** `thormail-adapter-generic-rest` is `Generic REST`. The description says how each word is written. */
function titleOf(packageName: string, description: string): string {
    const written = new Map(description.split(/[^\p{L}\p{N}]+/u).map(word => [word.toLowerCase(), word]));
    const words = packageName.slice(PACKAGE_PREFIX.length).split('-').map(word => written.get(word) ?? word).join(' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Both lists as one: first the installed ones, and then the ones that more people use. */
export function joinPackages(installed: InstalledPackage[], published: PublishedPackage[]): Package[] {
    const own = new Map(installed.map(item => [item.packageName, item]));
    const all = new Map(published.map(item => [item.name, item]));
    return [...new Set([...own.keys(), ...all.keys()])].map((name): Package => {
        const [mine, theirs] = [own.get(name), all.get(name)];
        return {
            name,
            title: mine?.metadata.name ?? titleOf(name, theirs?.description ?? ''),
            description: theirs?.description || mine?.metadata.description || '',
            channel: findChannel(theirs?.keywords ?? [mine?.metadata.type ?? 'email']),
            author: theirs?.author ?? mine?.author ?? '',
            isVerified: theirs?.isVerified ?? mine?.isVerified ?? false,
            installed: mine,
            published: theirs
        };
    }).sort((a, b) => Number(Boolean(b.installed)) - Number(Boolean(a.installed)) || (b.published?.downloads ?? 0) - (a.published?.downloads ?? 0) || a.title.localeCompare(b.title));
}

export const findPackages = (packages: Package[], search: string): Package[] =>
    findByText(packages, search, ({ name, title, description, published }) => [name, title, description, ...published?.keywords ?? []].join(' '));

export type PackageState = 'broken' | 'update' | 'installed' | 'available';

export function packageState({ installed }: Package): PackageState {
    if (!installed || installed.status === 'uninstalled') return 'available';
    if (installed.status === 'corrupted') return 'broken';
    return installed.updateAvailable ? 'update' : 'installed';
}

type ScoreLevel = 'good' | 'warning' | 'bad';

export function rateScore(score: number): ScoreLevel {
    if (score >= 80) return 'good';
    return score >= 50 ? 'warning' : 'bad';
}

/** The author of a package writes these addresses, so only the ones of the web are links. */
export function toWebAddress(address: string | undefined): string | undefined {
    const url = URL.parse(address?.replace(/^git\+/, '').replace(/\.git$/, '') ?? '');
    return url?.protocol === 'https:' || url?.protocol === 'http:' ? url.href : undefined;
}
