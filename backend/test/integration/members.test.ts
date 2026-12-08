import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { startBackend, type Workspace } from './helpers.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let admin: string;
let adminId: string;

before(async () => {
    backend = await startBackend();
    const system = await backend.createWorkspace();
    await backend.db.query(
        "INSERT INTO app_settings (key, value) VALUES ('transactional_workspace_id', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [JSON.stringify(system.id)]
    );
});
beforeEach(async () => {
    workspace = await backend.createWorkspace();
    admin = await backend.createUser(workspace, 'admin');
    adminId = (await members())[0]!.id;
    await backend.db.query('DELETE FROM attempt_counters');
});
after(() => backend?.stop());

const call = (method: string, path = '', body?: object, token = admin) => backend.request(method, `/api/members${path}`, { token, body });
const members = async (token = admin) => (await call('GET', '', undefined, token)).json as { id: string; email: string; roleId: string; status: string }[];
/** The id of a default role, in the current workspace or another one. */
const roleId = async (preset: string, of: Workspace = workspace): Promise<string> =>
    (await backend.db.query('SELECT id FROM workspace_roles WHERE workspace_id = $1 AND preset = $2', [of.id, preset])).rows[0].id;
const find = async (email: string) => (await members()).find(member => member.email === email);

test('nobody changes, blocks or removes themselves', async () => {
    for (const [method, body] of [['PUT', { roleId: await roleId('member') }], ['PUT', { status: 'suspended' }], ['DELETE', undefined]] as const) {
        const { status, json } = await call(method, `/${adminId}`, body);
        assert.deepEqual([status, json.error], [400, 'members.not_yourself'], method);
    }
});

test('the default manager and member roles do not manage the people', async () => {
    for (const preset of ['manager', 'member'] as const) {
        const token = await backend.createUser(workspace, preset);
        for (const [method, path] of [['GET', ''], ['POST', ''], ['GET', `/${adminId}`], ['PUT', `/${adminId}`], ['DELETE', `/${adminId}`]] as const) {
            assert.equal((await call(method, path, method === 'GET' ? undefined : {}, token)).status, 403, `${preset} ${method}`);
        }
    }
});

test('a new member receives an email without a password, and their workspace name is only text', async () => {
    await backend.db.query("UPDATE workspaces SET name = '<img src=x>' WHERE id = $1", [workspace.id]);
    assert.equal((await call('POST', '', { email: 'ana@example.com', roleId: await roleId('member') })).status, 201);
    assert.equal((await find('ana@example.com'))?.status, 'active');
    const { body } = await backend.until(async () =>
        (await backend.db.query("SELECT payload->>'body' AS body FROM email_queue WHERE payload->>'to' = 'ana@example.com'")).rows[0]);
    assert.match(body, /&lt;img src=x&gt;/);
    assert.doesNotMatch(body, /<img|<code>/);

    assert.equal((await call('POST', '', { email: 'ana@example.com', roleId: await roleId('member') })).status, 400);
    for (const wrong of [{ email: 'ana', roleId: await roleId('member') }, { email: 'b@example.com' }, { email: 'b@example.com', roleId: 'root' }]) {
        assert.equal((await call('POST', '', wrong)).status, 400, JSON.stringify(wrong));
    }
});

test('the owner of the installation is in no list, and nobody can add, change or block them', async () => {
    const owner = await backend.createOwnerToken(workspace);
    const { rows: [{ id: ownerId, email }] } = await backend.db.query('SELECT id, email FROM users WHERE is_owner');
    assert.ok(!(await members()).some(({ id }) => id === ownerId));
    assert.ok(!(await members(owner)).some(({ id }) => id === ownerId), 'not even for themselves');
    const mails = async () => Number((await backend.db.query("SELECT count(*) FROM email_queue WHERE payload->>'to' = $1", [email])).rows[0].count);
    const before = await mails();
    assert.equal((await call('POST', '', { email, roleId: await roleId('member') })).status, 201, 'the same answer as for anybody');
    assert.ok(!(await members()).some(({ id }) => id === ownerId), 'and nothing changes');
    assert.equal(await mails(), before, 'not even an email');
    for (const [method, body] of [['GET', undefined], ['PUT', { status: 'suspended' }], ['PUT', { roleId: await roleId('member') }], ['DELETE', undefined]] as const) {
        assert.equal((await call(method, `/${ownerId}`, body)).status, 404, method);
    }
    assert.equal((await backend.db.query('SELECT status FROM users WHERE id = $1', [ownerId])).rows[0].status, 'active');
});

test('people of other workspaces cannot be seen or changed, except by the owner', async () => {
    const other = await backend.createWorkspace();
    await backend.createUser(other, 'admin');
    const { rows: [stranger] } = await backend.db.query('SELECT user_id AS id FROM workspace_members WHERE workspace_id = $1', [other.id]);
    for (const [method, body] of [['GET', undefined], ['PUT', { status: 'suspended' }], ['DELETE', undefined]] as const) {
        assert.equal((await call(method, `/${stranger.id}`, body)).status, 404, method);
    }
    assert.equal((await call('GET', '/not-an-id')).status, 404);
    assert.equal((await backend.db.query('SELECT status FROM users WHERE id = $1', [stranger.id])).rows[0].status, 'active');
    assert.equal((await call('GET', `/${stranger.id}`, undefined, await backend.createOwnerToken(other))).status, 200);
});

test('a person without workspaces is suspended, and comes back when they are added again', async () => {
    const email = 'back@example.com';
    const status = async () => (await backend.db.query('SELECT status FROM users WHERE email = $1', [email])).rows[0].status as string;
    await call('POST', '', { email, roleId: await roleId('member') });
    const id = (await find(email))!.id;
    assert.equal((await call('GET', `/${id}`)).json.workspaces.length, 1);

    assert.equal((await call('DELETE', `/${id}`)).status, 200);
    assert.equal(await status(), 'inactive');
    await call('POST', '', { email, roleId: await roleId('member') });
    assert.equal(await status(), 'active');

    // A block made on purpose is not undone from another workspace, also after the person was removed from the last one.
    assert.equal((await call('PUT', `/${id}`, { status: 'suspended' })).status, 200);
    assert.equal((await call('DELETE', `/${id}`)).status, 200);
    assert.equal(await status(), 'suspended');
    const other = await backend.createWorkspace();
    assert.equal((await call('POST', '', { email, roleId: await roleId('member', other) }, await backend.createUser(other, 'admin'))).status, 201);
    assert.equal(await status(), 'suspended');
});

test('blocking a person needs to manage the people of all their workspaces', async () => {
    const email = 'shared@example.com';
    const other = await backend.createWorkspace();
    const otherAdmin = await backend.createUser(other, 'admin');
    await call('POST', '', { email, roleId: await roleId('member') });
    await call('POST', '', { email, roleId: await roleId('member', other) }, otherAdmin);
    const id = (await find(email))!.id;

    const refused = await call('PUT', `/${id}`, { status: 'suspended' });
    assert.deepEqual([refused.status, refused.json.error], [403, 'members.cannot_block']);
    assert.equal((await find(email))?.status, 'active');
    assert.deepEqual((await call('GET', `/${id}`)).json.workspaces.map((shown: { id: string }) => shown.id), [workspace.id]);
    assert.equal((await call('PUT', `/${id}`, { roleId: await roleId('manager') })).status, 200, 'the role is only for this workspace');

    await backend.addMember(other, adminId, 'admin');
    assert.equal((await call('PUT', `/${id}`, { status: 'suspended' })).status, 200);
});

test('a role gives only its permissions, and nobody gives or takes away more than they have', async () => {
    const helper = await backend.createUser(workspace, { roleId: await backend.createRole(workspace, ['users.view', 'users.create', 'users.edit', 'queue.view']) });
    const add = (email: string, role: string) => call('POST', '', { email, roleId: role }, helper);
    const reader = await backend.createRole(workspace, ['queue.view']);
    assert.equal((await add('reader@example.com', reader)).status, 201);
    const refused = await add('boss@example.com', await roleId('admin'));
    assert.deepEqual([refused.status, refused.json.error], [403, 'roles.not_yours'], 'admin can do more than the helper');
    assert.equal((await call('PUT', `/${adminId}`, { roleId: reader }, helper)).status, 403, 'nor take away what the admin has');
    for (const status of ['suspended', 'active']) {
        const answer = await call('PUT', `/${adminId}`, { status }, helper);
        assert.deepEqual([answer.status, answer.json.error], [403, 'roles.not_yours'], `nor block or unblock somebody who can do more: ${status}`);
    }
    assert.equal((await backend.db.query('SELECT status FROM users WHERE id = $1', [adminId])).rows[0].status, 'active');
    assert.equal((await call('DELETE', `/${(await find('reader@example.com'))!.id}`, undefined, helper)).status, 403, 'it has no users.delete');

    const other = await backend.createWorkspace();
    assert.equal((await call('POST', '', { email: 'x@example.com', roleId: await roleId('member', other) })).status, 404, 'a role of another workspace does not exist here');
});

test('roles are created, changed and deleted inside their workspace', async () => {
    const roles = (method: string, path = '', body?: object, token = admin) => backend.request(method, `/api/roles${path}`, { token, body });
    const created = await roles('POST', '', { name: 'Support', permissions: ['queue.view', 'queue.edit', 'queue.view'] });
    assert.equal(created.status, 201);
    const list = (await roles('GET')).json as { id: string; permissions: string[] }[];
    assert.deepEqual(list.find(role => role.id === created.json.id)?.permissions, ['queue.view', 'queue.edit']);
    assert.equal((await roles('POST', '', { name: 'Support', permissions: [] })).status, 409);
    assert.equal((await roles('POST', '', { name: 'Bad', permissions: ['queue.fly'] })).status, 400);
    assert.equal((await roles('POST', '', { permissions: [] })).status, 400);

    assert.equal((await roles('PUT', `/${await roleId('member')}`, { permissions: ['home.view'] })).status, 200, 'a default role keeps its translated name');
    assert.equal((await roles('PUT', `/${created.json.id}`, { name: 'Help', permissions: ['queue.view'] })).status, 200);

    const editor = await backend.createUser(workspace, { roleId: await backend.createRole(workspace, ['roles.view', 'roles.edit', 'queue.view']) });
    const escalation = await roles('PUT', `/${created.json.id}`, { name: 'Help', permissions: ['queue.view', 'queue.delete'] }, editor);
    assert.deepEqual([escalation.status, escalation.json.permissions], [403, ['queue.delete']]);

    await call('POST', '', { email: 'help@example.com', roleId: created.json.id });
    assert.equal((await roles('DELETE', `/${created.json.id}`)).status, 409, 'somebody has it');
    await call('DELETE', `/${(await find('help@example.com'))!.id}`);
    assert.equal((await roles('DELETE', `/${created.json.id}`)).status, 200);

    const other = await backend.createWorkspace();
    assert.equal((await roles('DELETE', `/${await roleId('admin', other)}`)).status, 404);
});
