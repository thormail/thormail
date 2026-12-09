import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import { startBackend, type Workspace } from './helpers.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let other: Workspace;
let admin: string;
let member: string;
let owner: string;

before(async () => {
    backend = await startBackend();
    workspace = await backend.createWorkspace();
    other = await backend.createWorkspace();
    admin = await backend.createUser(workspace, 'admin');
    member = await backend.createUser(workspace, 'member');
    owner = await backend.createOwnerToken(workspace);
    for (const identifier of ['thormail:one', 'thormail:two']) {
        await backend.db.query(
            "INSERT INTO email_providers_config (workspace_id, identifier, credentials_enc, is_active) VALUES ($1, $2, '', true)", [workspace.id, identifier]
        );
    }
});
after(() => backend?.stop());

const rule = {
    name: 'Rule', field_path: 'to', match_type: 'domain', match_value: 'example.com', priority: 1, adapters: [{ adapter: 'thormail:two', priority: 100 }]
};
const rules = (method: string, path = '', body?: object, token = admin, headers = {}) =>
    backend.request(method, `/api/adapter-rules${path}`, { token, body, headers });
const templates = (method: string, path = '', body?: object, token = admin) => backend.request(method, `/api/templates${path}`, { token, body });
async function send(message: object) {
    const { status, json, text } = await backend.request('POST', '/v1/send', {
        body: { to: 'user@example.com', ...message }, headers: { 'x-workspace-id': workspace.id, 'x-api-key': workspace.apiKey }
    });
    assert.equal(status, 202, text);
    return (await backend.db.query('SELECT provider_identifier, payload FROM email_queue WHERE request_id = $1', [json.id])).rows[0];
}

test('a role that can only view the rules reads and tries them, and does not change them', async () => {
    const { status, json } = await rules('POST', '', rule);
    assert.equal(status, 201);
    const reader = await backend.createUser(workspace, { roleId: await backend.createRole(workspace, ['rules.view']) });
    assert.equal((await rules('GET', '', undefined, reader)).json.total, 1);
    assert.equal((await rules('GET', '', undefined, member)).status, 403, 'the member role does not see them');
    assert.notEqual((await rules('POST', '/test', rule, reader)).status, 403);
    for (const [method, path] of [['POST', ''], ['PUT', `/${json.id}`], ['DELETE', `/${json.id}`]] as const) {
        assert.equal((await rules(method, path, rule, reader)).status, 403, `${method} ${path}`);
    }
    await rules('DELETE', `/${json.id}`);
});

test('the header of the request does not choose the workspace', async () => {
    const { json } = await rules('POST', '', rule, admin, { 'x-workspace-id': other.id });
    assert.equal((await backend.db.query('SELECT workspace_id FROM adapter_routing_rules WHERE id = $1', [json.id])).rows[0].workspace_id, workspace.id);
    const stranger = await backend.createUser(other, 'admin');
    for (const method of ['GET', 'PUT', 'DELETE']) {
        const body = method === 'GET' ? undefined : rule;
        assert.equal((await rules(method, `/${json.id}`, body, stranger, { 'x-workspace-id': workspace.id })).status, 404, method);
    }
    await rules('DELETE', `/${json.id}`);
});

test('a rule works at once, and can be turned off after its adapter is deleted', async () => {
    const { json: { id } } = await rules('POST', '', rule);
    await backend.until(async () => (await send({ subject: 'x', body: 'x' })).provider_identifier === 'thormail:two');

    await backend.db.query("DELETE FROM email_providers_config WHERE identifier = 'thormail:two'");
    const off = await rules('PUT', `/${id}`, { is_active: false });
    assert.equal(off.status, 200, off.text);
    assert.deepEqual([off.json.is_active, off.json.name, off.json.adapters], [false, rule.name, rule.adapters]);
    assert.equal((await rules('PUT', `/${id}`, { adapters: [{ adapter: 'thormail:none', priority: 1 }] })).status, 400);
    assert.deepEqual((await rules('DELETE', `/${id}`)).json, { success: true, id });
    assert.equal((await rules('GET', `/${id}`)).status, 404);
});

test('the order of the rules is saved in one step, and only when it has all of them', async () => {
    const names = ['A', 'B', 'C'];
    const ids: string[] = [];
    for (const name of names) ids.push((await rules('POST', '', { ...rule, name, adapters: [{ adapter: 'thormail:one', priority: 1 }] })).json.id);
    const order = async () => (await rules('GET')).json.rules.map((saved: { name: string }) => saved.name).join('');
    const [a, b, c] = ids;
    assert.equal((await rules('PUT', '/order', { ids: [c, a, b] })).status, 200);
    assert.equal(await order(), 'CAB');
    for (const [wrong, status] of [[[a, b], 409], [[a, b, randomUUID()], 409], [[a, a, b], 400], [['x'], 400], ['x', 400]] as const) {
        assert.equal((await rules('PUT', '/order', { ids: wrong })).status, status, JSON.stringify(wrong));
    }
    assert.equal((await rules('PUT', '/order', { ids }, member)).status, 403);
    assert.equal(await order(), 'CAB');

    const together = await Promise.all(Array.from({ length: 20 }, (_, index) => rules('PUT', '/order', { ids: index % 2 ? [a, b, c] : [c, b, a] })));
    assert.deepEqual(new Set(together.map(({ status }) => status)), new Set([200]));
    assert.match(await order(), /^(ABC|CBA)$/, 'never a mix of two orders');

    // Somebody deletes a rule while another person moves it: the order is saved with all of them, or not at all.
    await rules('PUT', '/order', { ids: [a, b, c] });
    const client = await backend.db.connect();
    await client.query('BEGIN');
    await client.query('DELETE FROM adapter_routing_rules WHERE id = $1', [b]);
    const late = rules('PUT', '/order', { ids: [c, b, a] });
    const isWaiting = async () => (await backend.db.query(`
        SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%array_position%'
    `)).rowCount;
    for (const deadline = Date.now() + 10_000; !await isWaiting(); await setTimeout(10)) assert.ok(Date.now() < deadline, 'the change of the order does not wait');
    await client.query('COMMIT');
    client.release();
    assert.equal((await late).status, 409);
    assert.equal(await order(), 'AC');
    for (const id of [a, c]) await rules('DELETE', `/${id}`);
});

test('wrong rules are rejected, and a condition can be tried', async () => {
    const one = { ...rule, adapters: [{ adapter: 'thormail:one', priority: 1 }] };
    for (const wrong of [
        { name: '' }, { match_type: 'other' }, { match_type: 'regex', match_value: '(' }, { match_value: '' }, { adapters: [] },
        { adapters: [{}] }, { adapters: ['thormail:one'] }, { adapters: [{ adapter: 'thormail:none' }] }, { priority: 'high' }, { name: 'x'.repeat(256) }
    ]) {
        assert.equal((await rules('POST', '', { ...one, ...wrong })).status, 400, JSON.stringify(wrong));
    }
    const check = async (sample_payload: object) => (await rules('POST', '/test', { ...rule, sample_payload })).json;
    assert.equal((await check({ to: 'a@example.com' })).matches, true);
    assert.equal((await check({ to: 'a@example.org' })).matches, false);
    assert.equal((await check({})).field_value, null);
});

test('templates are for owners and admins, and a change is used at once', async () => {
    assert.equal((await templates('GET', '', undefined, member)).status, 403);
    const created = await templates('POST', '', { name: 'Hello', subject: 'One', content_html: '<p>One</p>', folder: 'News' });
    assert.equal(created.status, 201, created.text);
    const { id } = created.json;
    assert.deepEqual([created.json.is_active, created.json.editor_type, created.json.design_json], [true, 'CODE', {}]);
    assert.equal((await send({ templateId: id })).payload.subject, 'One');

    const updated = await templates('PUT', `/${id}`, { subject: 'Two', folder: null, design_json: { blocks: [1] } });
    assert.deepEqual([updated.json.name, updated.json.content_html, updated.json.folder, updated.json.design_json], ['Hello', '<p>One</p>', null, { blocks: [1] }]);
    await backend.until(async () => (await send({ templateId: id })).payload.subject === 'Two');
    // Any change in the database counts, not only the ones of the dashboard.
    await backend.db.query("UPDATE templates SET subject = 'Three' WHERE id = $1", [id]);
    await backend.until(async () => (await send({ templateId: id })).payload.subject === 'Three');

    assert.equal((await templates('DELETE', `/${id}`)).status, 200);
    for (const path of [`/${id}`, '/0', '/abc', '/99999999999']) assert.equal((await templates('GET', path)).status, 404, path);
});

test('a template that another person saved meanwhile is not replaced', async () => {
    const { json: { id, updated_at } } = await templates('POST', '', { name: 'Shared', subject: 'One' });
    const first = await templates('PUT', `/${id}`, { subject: 'Two', updated_at });
    assert.equal(first.status, 200, first.text);
    const second = await templates('PUT', `/${id}`, { subject: 'Three', updated_at });
    assert.deepEqual([second.status, second.json.error], [409, 'templates.changed']);
    assert.equal((await templates('GET', `/${id}`)).json.subject, 'Two');
    assert.equal((await templates('PUT', `/${id}`, { subject: 'Three', updated_at: first.json.updated_at })).status, 200);
    assert.equal((await templates('PUT', `/${id}`, { subject: 'Four', updated_at: 'x' })).status, 400);
    await templates('DELETE', `/${id}`);
    assert.equal((await templates('PUT', `/${id}`, { subject: 'Four', updated_at })).status, 404);
});

test('wrong templates are rejected', async () => {
    for (const wrong of [{}, { name: '' }, { name: 'x'.repeat(256) }, { name: 'x', subject: 'x'.repeat(256) }, { name: 'x', design_json: 'x' }]) {
        assert.equal((await templates('POST', '', wrong)).status, 400, JSON.stringify(wrong));
    }
    const { json: { id } } = await templates('POST', '', { name: 'x' });
    assert.equal((await templates('PUT', `/${id}`, { other: 1 })).status, 400);
});

test('a template of a workspace is only for it, and it can become global', async () => {
    const otherAdmin = await backend.createUser(other, 'admin');
    const sendFrom = (owner: Workspace, templateId: number) => backend.request('POST', '/v1/send', {
        body: { to: 'user@example.com', templateId }, headers: { 'x-workspace-id': owner.id, 'x-api-key': owner.apiKey }
    });
    const { json: own } = await templates('POST', '', { name: 'Own', subject: 'Own' });
    const { json: shared } = await templates('POST', '', { name: 'Shared', subject: 'Shared', scope: 'global' }, owner);
    assert.deepEqual([own.scope, shared.scope], ['workspace', 'global']);

    assert.equal((await send({ templateId: own.id })).payload.subject, 'Own');
    const foreign = await sendFrom(other, own.id);
    assert.deepEqual([foreign.status, foreign.json.error], [404, 'Template not found'], 'the same answer as a template that does not exist');
    assert.equal((await sendFrom(other, shared.id)).status, 202);
    const seen = async (token: string) => (await templates('GET', '', undefined, token)).json.map(({ id }: { id: number }) => id);
    assert.ok(!(await seen(otherAdmin)).includes(own.id));
    for (const [method, body] of [['GET'], ['PUT', { subject: 'x' }], ['DELETE']] as const) {
        assert.equal((await templates(method, `/${own.id}`, body, otherAdmin)).status, 404, method);
    }

    assert.equal((await templates('PUT', `/${shared.id}`, { scope: 'workspace' }, owner)).status, 400, 'others can be using it');
    const moved = await templates('PUT', `/${own.id}`, { scope: 'global' }, owner);
    assert.deepEqual([moved.status, moved.json.scope, moved.json.name], [200, 'global', 'Own']);
    await backend.until(async () => (await sendFrom(other, own.id)).status === 202);
});

test('only the owner creates or changes a global template, and an admin works with the ones of the workspace', async () => {
    const ownerOnly = (answer: { status: number; json: { error?: string } }) => assert.deepEqual([answer.status, answer.json.error], [403, 'templates.owner_only']);
    ownerOnly(await templates('POST', '', { name: 'Global', scope: 'global' }));
    ownerOnly(await templates('POST', '', { name: 'Global', scope: 'global' }, await backend.createUser(workspace, 'admin')));
    const { json: global } = await templates('POST', '', { name: 'Global', scope: 'global' }, owner);
    const { json: mine } = await templates('POST', '', { name: 'Mine' });
    assert.equal(mine.scope, 'workspace');

    assert.equal((await templates('GET', `/${global.id}`)).status, 200, 'an admin sees it and uses it');
    ownerOnly(await templates('PUT', `/${global.id}`, { subject: 'x' }));
    ownerOnly(await templates('DELETE', `/${global.id}`));
    ownerOnly(await templates('PUT', `/${mine.id}`, { scope: 'global' }));
    assert.equal((await templates('PUT', `/${mine.id}`, { subject: 'x' })).status, 200);
    assert.equal((await templates('PUT', `/${global.id}`, { subject: 'x' }, owner)).status, 200);
    assert.equal((await templates('DELETE', `/${global.id}`, undefined, owner)).status, 200);
});

test('the templates of a workspace go with it', async () => {
    const gone = await backend.createWorkspace();
    const { rows: [{ id }] } = await backend.db.query("INSERT INTO templates (name, workspace_id) VALUES ('Gone', $1) RETURNING id", [gone.id]);
    await backend.db.query('DELETE FROM workspaces WHERE id = $1', [gone.id]);
    assert.equal((await backend.db.query('SELECT 1 FROM templates WHERE id = $1', [id])).rowCount, 0);
});

test('the emails of ThorMail use a template that their workspace can use', async () => {
    const owner = await backend.createOwnerToken(workspace);
    const save = (body: object) => backend.request('PUT', '/api/settings/global', { token: owner, body });
    const { json: foreign } = await templates('POST', '', { name: 'Theirs', scope: 'workspace' }, await backend.createUser(other, 'admin'));
    const { json: own } = await templates('POST', '', { name: 'Mine', scope: 'workspace' });
    assert.equal((await save({ transactional_workspace_id: workspace.id, transactional_email_template_id: own.id })).status, 200);
    const wrong = await save({ transactional_email_template_id: foreign.id });
    assert.deepEqual([wrong.status, wrong.json.error], [400, 'settings.template_elsewhere']);
    await save({ transactional_email_template_id: null });
});

test('a rule with a very slow pattern is ignored, and the API keeps answering', async () => {
    const slow = { field_path: 'data.text', match_type: 'regex', match_value: '.*.*x' };
    const text = 'a'.repeat(5_000);
    const tried = await backend.request('POST', '/api/adapter-rules/test', { token: admin, body: { ...slow, sample_payload: { data: { text } } } });
    assert.deepEqual([tried.status, tried.json.error], [400, 'rule.too_slow']);

    const busy = await backend.createWorkspace();
    await backend.db.query(`
        INSERT INTO email_providers_config (workspace_id, identifier, credentials_enc, is_active) VALUES ($1, 'thormail:one', '', true), ($1, 'thormail:two', '', true)
    `, [busy.id]);
    const add = (match: object, adapter: string, priority: number) => backend.db.query(`
        INSERT INTO adapter_routing_rules (workspace_id, name, is_active, priority, field_path, match_type, match_value, adapters)
        SELECT $1, 'Rule', true, $2, field_path, match_type, match_value, $4 FROM jsonb_to_record($3) AS rule(field_path text, match_type text, match_value text)
    `, [busy.id, priority, JSON.stringify(match), JSON.stringify([{ adapter, priority: 1 }])]);
    for (let index = 0; index < 50; index++) await add(slow, 'thormail:one', 10);
    await add({ field_path: 'to', match_type: 'domain', match_value: 'example.com' }, 'thormail:two', 1);

    const start = performance.now();
    const { status, json } = await backend.request('POST', '/v1/send-batch', {
        headers: { 'x-workspace-id': busy.id, 'x-api-key': busy.apiKey },
        body: { subject: 'Hello', data: { text }, emails: Array.from({ length: 100 }, (_, index) => ({ to: `user${index}@example.com` })) }
    });
    assert.equal(status, 202);
    assert.ok(performance.now() - start < 3_000, 'fifty slow rules and a hundred messages would need minutes');
    const { rows } = await backend.db.query('SELECT DISTINCT requested_adapter FROM email_queue WHERE request_id = ANY($1)', [json.ids]);
    assert.deepEqual(rows, [{ requested_adapter: 'thormail:two' }], 'the next rule decides');
});
