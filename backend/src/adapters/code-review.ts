/** What the code of an adapter can do, found by reading its text. It shows what to look at, and proves nothing. */

type CheckStatus = 'pass' | 'info' | 'warn' | 'fail';

export interface Check {
    name: string;
    status: CheckStatus;
    details: string;
    severity?: 'CRITICAL' | 'HIGH';
    /** Text of the dashboard that explains the check. */
    noticeKey?: string;
    metadata?: { networkDetails?: { type: string; url: string; methods: string[] }[]; dependencies?: string[] };
}

export interface SourceFile {
    path: string;
    content: string;
}

const MAX_LINE_LENGTH = 5_000;
const MAX_LISTED = 20;

const importOf = (...modules: string[]) =>
    new RegExp(`(?:from|import|require)\\s*\\(?\\s*['"\`](?:node:)?(?:${modules.join('|')})(?:/[a-z]+)?['"\`]`);

/** An adapter only needs to call the API of its provider, so each of these deserves a look. */
const RISKS: { name: string; status: 'warn' | 'fail'; pattern: RegExp }[] = [
    { name: 'Runs commands or other processes', status: 'fail', pattern: importOf('child_process', 'cluster', 'worker_threads') },
    { name: 'Runs code built from text', status: 'fail', pattern: /\beval\s*\(|\bnew\s+Function\s*\(|\bprocess\.binding\b/ },
    { name: 'Runs code built from text', status: 'fail', pattern: importOf('vm') },
    { name: 'Uses local files', status: 'warn', pattern: importOf('fs') },
    { name: 'Reads environment variables', status: 'warn', pattern: /\bprocess\s*(?:\.\s*env\b|\[)/ },
    { name: 'Opens its own network server or socket', status: 'warn', pattern: importOf('net', 'dgram', 'tls') },
    { name: 'Has encoded text', status: 'warn', pattern: /(?:\\x[0-9a-f]{2}){8}|(?:\\u[0-9a-f]{4}){8}|[A-Za-z0-9+/]{400}/i }
];

const ADDRESS = /\bhttps?:\/\/[a-z0-9][a-z0-9.-]*[a-z0-9]/gi;

export function reviewCode(files: SourceFile[]): Check[] {
    const checks: Check[] = [];
    for (const [name, risks] of Map.groupBy(RISKS, risk => risk.name)) {
        const found = files.filter(({ content }) => risks.some(({ pattern }) => pattern.test(content))).map(({ path }) => path);
        if (found.length > 0) checks.push(toRisk(name, risks[0]?.status === 'fail', `In ${listSome(found)}`));
    }
    const unreadable = files.filter(({ content }) => content.split('\n').some(line => line.length > MAX_LINE_LENGTH));
    if (unreadable.length > 0) checks.push(toRisk('Has code that a person cannot read', false, `In ${listSome(unreadable.map(({ path }) => path))}`));
    if (checks.length === 0) checks.push({ name: 'Code', status: 'pass', details: `Nothing unusual in ${files.length} files` });

    const addresses = [...new Set(files.flatMap(({ content }) => content.match(ADDRESS) ?? []))].sort().slice(0, MAX_LISTED);
    if (addresses.length > 0) {
        checks.push({
            name: 'Addresses in the code', status: 'info', details: addresses.join(', '), noticeKey: 'audit_notice_network',
            metadata: { networkDetails: addresses.map(url => ({ type: new URL(url).protocol.slice(0, -1), url, methods: ['?'] })) }
        });
    }
    return checks;
}

export function toRisk(name: string, isCritical: boolean, details: string): Check {
    return { name, details, status: isCritical ? 'fail' : 'warn', severity: isCritical ? 'CRITICAL' : 'HIGH' };
}

/** From 100, when there is nothing to look at, to 1. */
export function calculateScore(checks: Check[]): number {
    const count = (status: CheckStatus) => checks.filter(check => check.status === status).length;
    return Math.max(1, 100 - 30 * count('fail') - 10 * count('warn'));
}

const listSome = (items: string[]) =>
    items.slice(0, 5).join(', ') + (items.length > 5 ? ` and ${items.length - 5} more` : '');
