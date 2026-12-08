import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ALL_PERMISSIONS, PRESETS } from '@thormail/shared/permissions';
import { startBackend, type Workspace } from './helpers.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let other: Workspace;
const tokens: Record<string, string> = {};
const PEOPLE = ['owner', ...PRESETS] as const;

before(async () => {
    backend = await startBackend();
    workspace = await backend.createWorkspace();
    other = await backend.createWorkspace();
    tokens.owner = await backend.createOwnerToken(workspace);
    for (const preset of PRESETS) tokens[preset] = await backend.createUser(workspace, preset);
});
after(() => backend?.stop());

const call = (method: string, path: string, who: string, body?: object) =>
    backend.request(method, `/api/workspace${path}`, { token: tokens[who], body });

test('each default role does its part, and the owner does everything', async () => {
    const config = { identifier: 'thormail:smtp', credentials: { host: 'localhost' } };
    const managers = ['owner', 'admin', 'manager'];
    const cases: [method: string, path: string, body: object | undefined, allowed: string[]][] = [
        ['GET', '', undefined, [...PEOPLE]],
        ['GET', '/config', undefined, managers],
        ['POST', '/config', config, managers],
        ['DELETE', '/config', config, managers],
        ['PUT', `/${workspace.id}`, { name: 'Renamed' }, managers],
        ['POST', `/${workspace.id}/regenerate-key`, undefined, managers]
    ];
    for (const [method, path, body, allowed] of cases) {
        for (const who of PEOPLE) assert.equal((await call(method, path, who, body)).status, allowed.includes(who) ? 200 : 403, `${who} ${method} ${path}`);
    }
    for (const who of PRESETS) {
        assert.equal((await call('DELETE', `/${workspace.id}`, who)).status, 403, `only the owner deletes a workspace: ${who}`);
        assert.equal((await call('POST', '', who, { name: 'New' })).status, 403, `only the owner creates one: ${who}`);
    }
    assert.equal((await call('POST', '/config/test', 'member', config)).status, 403);
    assert.equal((await call('GET', `/${workspace.id}`, 'member')).json.api_key, undefined);
    assert.ok((await call('GET', `/${workspace.id}`, 'manager')).json.api_key);
});

test('a role of the workspace does exactly what its permissions say', async () => {
    const config = { identifier: 'thormail:smtp', credentials: { host: 'localhost' } };
    const viewer = await backend.createUser(workspace, { roleId: await backend.createRole(workspace, ['adapters.view', 'adapters.create']) });
    const request = (method: string, path: string, body?: object) => backend.request(method, `/api/workspace${path}`, { token: viewer, body });
    assert.equal((await request('GET', '/config')).status, 200);
    assert.equal((await request('DELETE', '/config', config)).status, 403);
    assert.equal((await call('DELETE', '/config', 'owner', config)).status, 200);
    assert.equal((await request('POST', '/config', config)).status, 200, 'a new connection is creating');
    const change = await request('POST', '/config', { ...config, priority: 5 });
    assert.deepEqual([change.status, change.json.permissions], [403, ['adapters.edit']], 'a saved one is changing');
    assert.equal((await request('PUT', `/${workspace.id}`, { name: 'Mine' })).status, 403);
});

test('a workspace of other people does not exist for the user, and the owner sees them all', async () => {
    for (const [method, path, body] of [
        ['GET', `/${other.id}`], ['PUT', `/${other.id}`, { name: 'Mine' }], ['POST', `/${other.id}/regenerate-key`],
        ['POST', '/switch', { workspaceId: other.id }], ['GET', '/not-an-id'], ['POST', '/switch', {}]
    ] as const) {
        assert.equal((await call(method, path, 'admin', body)).status, 404, `${method} ${path}`);
    }
    const ids = (await call('GET', '', 'owner')).json.map(({ id }: { id: string }) => id);
    assert.ok(ids.includes(workspace.id) && ids.includes(other.id));
    assert.equal((await call('GET', `/${other.id}`, 'owner')).status, 200);
});

test('the owner creates a workspace with its default roles, moves to it and deletes it, and one always stays', async () => {
    assert.equal((await call('POST', '', 'owner', { name: '  ' })).status, 400);
    const created = await call('POST', '', 'owner', { name: ' New ' });
    assert.equal(created.status, 201);
    assert.equal(created.json.name, 'New');

    const { json } = await call('POST', '/switch', 'owner', { workspaceId: created.json.id });
    assert.deepEqual([json.workspace.name, json.workspace.role, json.workspace.permissions.length], ['New', null, ALL_PERMISSIONS.length]);
    const roles = await backend.request('GET', '/api/roles', { token: json.token });
    assert.deepEqual(roles.json.map(({ preset }: { preset: string }) => preset), [...PRESETS], 'a new workspace has the default roles');
    const people = await backend.request('GET', '/api/members', { token: json.token });
    assert.deepEqual(people.json, [], 'the owner is in no list');
    assert.equal((await call('DELETE', `/${created.json.id}`, 'owner')).status, 200);
    assert.equal((await backend.request('GET', '/api/workspace/config', { token: json.token })).status, 401);

    const all = (await call('GET', '', 'owner')).json as { id: string }[];
    for (const { id } of all) if (id !== workspace.id) assert.equal((await call('DELETE', `/${id}`, 'owner')).status, 200);
    const last = await call('DELETE', `/${workspace.id}`, 'owner');
    assert.deepEqual([last.status, last.json.error], [400, 'workspaces.last']);
});

test('wrong settings of an adapter are rejected', async () => {
    const valid = { identifier: 'thormail:smtp', credentials: {} };
    for (const wrong of [{ identifier: undefined }, { credentials: 'text' }, { priority: 'high' }, { monthlyQuota: -1 }, { quotaResetDay: 32 }, { identifier: 'x'.repeat(101) }]) {
        assert.equal((await call('POST', '/config', 'admin', { ...valid, ...wrong })).status, 400, JSON.stringify(wrong));
    }
});
