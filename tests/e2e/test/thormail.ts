import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const API = process.env.THORMAIL_URL ?? 'http://app-backend:4000';
export const ROOT = process.env.REPOSITORY ?? '/repository';
const MAILBOX = process.env.MAILPIT_URL ?? 'http://mailpit:8025';
export const OWNER = { email: 'owner@example.com', password: process.env.OWNER_PASSWORD ?? '' };

/**
 * The published adapter that the tests install from npm, at the version of the devDependencies of this package, so
 * Dependabot proposes each new version and the whole suite tries it first. The other adapters are tested by their own
 * repositories, against the published images.
 */
export const SMTP_ADAPTER = {
    name: 'thormail-adapter-smtp',
    version: (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { devDependencies: Record<string, string> })
        .devDependencies['thormail-adapter-smtp'] ?? ''
};

export const SMTP = {
    host: 'mailpit', port: '1025', secure: 'false', auth_user: 'user', auth_pass: 'password', fromEmail: 'shop@example.com', fromName: 'Shop'
};

interface Answer {
    status: number;
    // Any, because each test checks the answer that it expects.
    json: any;
}

export async function call(method: string, path: string, { body, headers }: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Answer> {
    const response = await fetch(API + path, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        signal: AbortSignal.timeout(120_000),
        ...body !== undefined && { body: JSON.stringify(body) }
    });
    const text = await response.text();
    try {
        return { status: response.status, json: JSON.parse(text) };
    } catch {
        return { status: response.status, json: text };
    }
}

export async function until<Result>(what: string, check: () => Promise<Result>, timeoutMs = 30_000): Promise<NonNullable<Result>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const result = await check();
        if (result) return result;
        if (Date.now() > deadline) throw new Error(`It did not happen in time: ${what}`);
        await sleep(200);
    }
}

/** For the account, whose requests have a limit for each minute that all the tests share: it waits as long as the server says. */
export async function callInTurn(path: string, body: object): Promise<Answer> {
    for (;;) {
        const answer = await call('POST', `/api/auth/${path}`, { body });
        if (!answer.json.retryAfter) return answer;
        await sleep(answer.json.retryAfter * 1000);
    }
}

let session: Promise<string> | undefined;

/** The session of the first user. All the tests of a file share it, because the login has a limit of attempts. */
async function signInOwner(): Promise<string> {
    const { status, json } = await callInTurn('login', OWNER);
    if (status !== 200) throw new Error(`The login answered ${status}: ${JSON.stringify(json)}`);
    return json.token;
}

async function request(token: string, method: string, path: string, body?: unknown) {
    const { status, json } = await call(method, path, { body, headers: { authorization: `Bearer ${token}` } });
    if (status >= 400) throw new Error(`${method} ${path} answered ${status}: ${JSON.stringify(json)}`);
    return json;
}

/** A new workspace, so the tests do not share adapters, rules or messages. */
export async function createWorkspace(name: string) {
    const first = await (session ??= signInOwner());
    const { id } = await request(first, 'POST', '/api/workspace', { name });
    const { token } = await request(first, 'POST', '/api/workspace/switch', { workspaceId: id });
    const { api_key: apiKey } = await request(token, 'GET', `/api/workspace/${id}`);
    const keys = { 'x-workspace-id': id as string, 'x-api-key': apiKey as string };
    const status = async (jobId: string) => (await call('GET', `/v1/status/${jobId}`, { headers: keys })).json;

    return {
        id: id as string,
        /** The codes and the invitations of the people go out with this workspace. */
        sendsTheEmailsOfThorMail: () => request(token, 'PUT', '/api/settings/global', { transactional_workspace_id: id }),
        apiKey: apiKey as string,
        /** What the dashboard does. It throws if the answer is an error. */
        manage: (method: string, path: string, body?: unknown) => request(token, method, path, body),
        connect: (identifier: string, credentials: object, settings: object = {}) =>
            request(token, 'POST', '/api/workspace/config', { identifier, credentials, priority: 1, ...settings }),
        /** What an application does. */
        send: (message: object, headers: Record<string, string> = {}) => call('POST', '/v1/send', { body: message, headers: { ...keys, ...headers } }),
        sendBatch: (batch: object) => call('POST', '/v1/send-batch', { body: batch, headers: keys }),
        status,
        /** Waits until the message is not pending any more. */
        result: (jobId: string) => until(`the end of the message ${jobId}`, async () => {
            const job = await status(jobId);
            return !['pending', 'processing'].includes(job.status) && job;
        })
    };
}
export type TestWorkspace = Awaited<ReturnType<typeof createWorkspace>>;

/** The review that the owner sees before installing an adapter from npm. */
export async function review(packageName: string, version: string): Promise<{ name: string; status: string; details: string }[]> {
    const token = await (session ??= signInOwner());
    const { analysis } = await request(token, 'POST', '/api/modules/analyze', { packageName, version });
    return analysis.auditLog;
}

/** Installs an adapter from npm, as the dashboard does. @returns Its identifier. */
export async function install(packageName: string, version: string): Promise<string> {
    const token = await (session ??= signInOwner());
    const { analysis } = await request(token, 'POST', '/api/modules/analyze', { packageName, version });
    await request(token, 'POST', '/api/modules/install-final', { packageName, tempPath: analysis.tempPath });
    const { modules } = await request(token, 'GET', '/api/modules/installed');
    return modules.find((adapter: { packageName: string }) => adapter.packageName === packageName).adapterKey;
}

/** The address of these tests for the containers of ThorMail. */
export const ownAddress = (): string =>
    Object.values(networkInterfaces()).flat().find(item => item?.family === 'IPv4' && !item.internal)!.address;

interface NpmRegistry {
    url: string;
    close: () => void;
    publish: (name: string, version: string, code: string) => Promise<void>;
}

/** Uses a registry of the tests in place of npm while the work runs, as a company with its own registry does. */
export async function withOwnRegistry<Result>(packages: Record<string, string>, work: (registry: string) => Promise<Result>): Promise<Result> {
    const { startNpmRegistry } = await import(join(ROOT, 'shared/test/npm-registry.ts')) as { startNpmRegistry: (host: string) => Promise<NpmRegistry> };
    const token = await (session ??= signInOwner());
    const npm = await startNpmRegistry(ownAddress());
    try {
        for (const [name, code] of Object.entries(packages)) await npm.publish(name, '1.0.0', code);
        await request(token, 'PUT', '/api/settings/global', { npm_registry: npm.url });
        return await work(npm.url);
    } finally {
        await request(token, 'PUT', '/api/settings/global', { npm_registry: '' });
        npm.close();
    }
}

export const signIn = (email: string, password: string) => callInTurn('login', { email, password });

/** The last code that arrived to recover a password. */
export const passwordCode = (email: string) => until(`the code of ${email}`, async () =>
    (await inbox(email)).map(({ HTML }) => />\s*(\d{6})\s*</.exec(HTML)?.[1]).find(Boolean));

/** Adds a person with the role, who creates a password with the code of the email. @returns Their session. */
export async function addPerson(workspace: TestWorkspace, email: string, roleId: string, password: string): Promise<{ token: string; user: object }> {
    await workspace.manage('POST', '/api/members', { email, roleId });
    await callInTurn('forgot-password', { email });
    const { status } = await callInTurn('reset-password', { email, otp: await passwordCode(email), newPassword: password });
    if (status !== 200) throw new Error(`The password of ${email} was not saved: ${status}`);
    return (await signIn(email, password)).json;
}

/** The code of an authenticator app (RFC 6238). */
export function codeOf(secret: string, time: number): string {
    const bits = [...secret].map(letter => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(time / 30_000)));
    const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2)))).update(counter).digest();
    return String((hash.readUInt32BE(hash.at(-1)! & 0x0f) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export interface Mail {
    ID: string;
    Subject: string;
    From: { Name: string; Address: string };
    HTML: string;
}

/** What the mailbox has for an address. */
export async function inbox(address: string): Promise<Mail[]> {
    const search = await fetch(`${MAILBOX}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
    const { messages } = await search.json() as { messages: { ID: string }[] };
    return Promise.all(messages.map(async ({ ID }) => await (await fetch(`${MAILBOX}/api/v1/message/${ID}`)).json() as Mail));
}

/** How many messages arrived with this subject, without downloading them. */
export async function countMail(subject: string): Promise<number> {
    const response = await fetch(`${MAILBOX}/api/v1/search?limit=1&query=${encodeURIComponent(`subject:"${subject}"`)}`);
    return (await response.json() as { messages_count: number }).messages_count;
}

export const firstMail = (address: string) => until(`a message for ${address}`, async () => (await inbox(address))[0]);
