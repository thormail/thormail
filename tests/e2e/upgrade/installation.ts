import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { call, OWNER, until } from '../test/thormail.ts';

/** The database of the installation. Only the steps that need it open it. */
export const openDatabase = () => new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

/** What the steps leave for the next one. The data was made with the old version. */
export interface Installation {
    workspaceId: string;
    apiKey: string;
    adapter: string;
    templateId: number;
    /** Subjects, so the mailbox says how many times each one arrived. */
    sentBefore: { id: string; subject: string };
    scheduled: { id: string; subject: string; at: string };
    waiting: { id: string; subject: string }[];
    /** A second workspace, which the owner created. */
    branchId: string;
    /** The people that the owner added, with the role of the old version. */
    people: { email: string; role: 'admin' | 'member'; workspaceId: string }[];
}

const STATE_FILE = process.env.STATE_FILE ?? 'state.json';

export const save = (installation: Partial<Installation>) =>
    writeFileSync(STATE_FILE, JSON.stringify({ ...read(), ...installation }, null, 2));

export function read(): Partial<Installation> {
    try {
        return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as Partial<Installation>;
    } catch {
        return {};
    }
}

/** The old version starts without a health check that the test can wait for, so the steps wait for it themselves. */
const waitForBackend = () => until('the backend to answer', async () => (await call('GET', '/health').catch(() => undefined))?.status === 200, 120_000);

/** The session of the first user, with the password that the old version created. */
export async function signIn() {
    await waitForBackend();
    const { status, json } = await call('POST', '/api/auth/login', { body: OWNER });
    assert.equal(status, 200, `login: ${JSON.stringify(json)}`);
    const headers = { authorization: `Bearer ${json.token as string}`, 'x-workspace-id': json.user.workspaceId as string };
    const manage = async (method: string, path: string, body?: unknown) => {
        const answer = await call(method, path, { body, headers });
        assert.ok(answer.status < 400, `${method} ${path} answered ${answer.status}: ${JSON.stringify(answer.json)}`);
        return answer.json;
    };
    return { workspaceId: json.user.workspaceId as string, manage };
}

/** What an application does, with the API key of the workspace. */
export const send = (installation: Pick<Installation, 'workspaceId' | 'apiKey'>, message: object) =>
    call('POST', '/v1/send', { body: message, headers: { 'x-workspace-id': installation.workspaceId, 'x-api-key': installation.apiKey } });

export const status = async (installation: Pick<Installation, 'workspaceId' | 'apiKey'>, id: string) =>
    (await call('GET', `/v1/status/${id}`, { headers: { 'x-workspace-id': installation.workspaceId, 'x-api-key': installation.apiKey } })).json;
