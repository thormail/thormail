import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startBackend } from './helpers.ts';

type Backend = Awaited<ReturnType<typeof startBackend>>;
let backend: Backend;
let workspace: { id: string; apiKey: string };

before(async () => {
    backend = await startBackend();
    workspace = await backend.createWorkspace();
});
after(() => backend?.stop());

const EMAIL = { to: 'user@example.com', subject: 'Hello', body: 'Hi' };
const headers = (extra = {}) => ({ 'x-workspace-id': workspace.id, 'x-api-key': workspace.apiKey, ...extra });
const post = (path: string, body: unknown, extra = {}) => backend.request('POST', path, { body, headers: headers(extra) });
const send = (body: unknown, extra = {}) => post('/v1/send', body, extra);
const status = (id: string) => backend.request('GET', `/v1/status/${id}`, { headers: headers() });
const count = async () => (await backend.db.query('SELECT COUNT(*)::int AS n FROM email_queue')).rows[0].n as number;
const job = async (id: string) => (await backend.db.query('SELECT * FROM email_queue WHERE request_id = $1', [id])).rows[0];

test('an accepted message is already saved, with its history, and its status can be read at once', async () => {
    const answer = await send({ ...EMAIL, data: { name: 'Ana' }, campaign: 'x' });
    assert.equal(answer.status, 202);
    assert.equal(answer.json.status, 'accepted');
    const saved = await job(answer.json.id);
    assert.deepEqual(saved.payload, { ...EMAIL, type: 'EMAIL', data: { name: 'Ana' }, campaign: 'x' });
    const { rows } = await backend.db.query('SELECT status, "to" FROM worker_logs WHERE queue_id = $1', [saved.id]);
    assert.deepEqual(rows, [{ status: 'queued', to: EMAIL.to }]);

    const read = await status(answer.json.id);
    assert.equal(read.status, 200);
    assert.deepEqual(Object.keys(read.json).sort(), ['created_at', 'provider_identifier', 'response', 'status']);
    assert.equal(read.json.status, 'pending');
});

test('the status of a failed job has the reason, and other workspaces cannot read it', async () => {
    const { id } = (await send(EMAIL)).json;
    const { id: queueId } = await job(id);
    await backend.db.query("UPDATE email_queue SET status = 'failed' WHERE id = $1", [queueId]);
    await backend.db.query(
        "INSERT INTO worker_logs (queue_id, workspace_id, status, error, created_at) VALUES ($1, $2, 'failed_final', 'No route', NOW())",
        [queueId, workspace.id]
    );
    const { json } = await status(id);
    assert.equal(json.status, 'failed');
    assert.deepEqual(json.error, { message: 'No route' });

    const other = await backend.createWorkspace();
    const foreign = await backend.request('GET', `/v1/status/${id}`, { headers: { 'x-workspace-id': other.id, 'x-api-key': other.apiKey } });
    assert.equal(foreign.status, 404);
    assert.equal((await status('123')).status, 400);
});

test('wrong requests are rejected with the documented answers and nothing is saved', async () => {
    const before = await count();
    const cases: [body: unknown, status: number, code: string | undefined][] = [
        [{}, 400, undefined],
        [{ ...EMAIL, to: 'nobody' }, 400, 'invalid_email'],
        [{ to: EMAIL.to }, 400, 'missing_subject'],
        [{ ...EMAIL, templateId: 999 }, 404, undefined],
        [{ ...EMAIL, templateId: 'x' }, 404, undefined],
        [{ ...EMAIL, adapterId: 'test:none' }, 400, 'unknown_adapter'],
        [{ ...EMAIL, scheduledAt: 'tomorrow' }, 400, 'invalid_schedule'],
        [{ ...EMAIL, webhookUrl: 'http://app.example.com' }, 400, 'invalid_webhook_url'],
        [{ ...EMAIL, webhookUrl: 'https://10.0.0.1/a' }, 400, 'invalid_webhook_url'],
        [{ ...EMAIL, webhookUrl: '' }, 400, 'invalid_webhook_url'],
        [{ ...EMAIL, body: 'a\u0000b' }, 400, 'invalid_content'],
        [{ ...EMAIL, body: 'x'.repeat(2 * 1024 * 1024) }, 413, 'payload_too_large']
    ];
    for (const [body, expected, code] of cases) {
        const answer = await send(body);
        assert.equal(answer.status, expected, answer.text);
        assert.equal(answer.json.code, code);
        assert.ok(answer.json.error);
    }
    assert.equal(await count(), before);
    // The same characters written as text are valid.
    assert.equal((await send({ ...EMAIL, body: 'a\\u0000b' })).status, 202);
});

test('the API key is checked, and it stops working when it changes', async () => {
    const other = await backend.createWorkspace();
    const sendAs = (id: string, key: string) => backend.request('POST', '/v1/send', { body: EMAIL, headers: { 'x-workspace-id': id, 'x-api-key': key } });
    assert.equal((await sendAs(other.id, other.apiKey)).status, 202);
    assert.equal((await sendAs(other.id, workspace.apiKey)).status, 401);
    assert.equal((await sendAs('1', other.apiKey)).status, 401);
    assert.equal((await backend.request('POST', '/v1/send', { body: EMAIL })).status, 401);

    await backend.db.query("UPDATE workspaces SET api_key = 'new-key' WHERE id = $1", [other.id]);
    await backend.until(async () => (await sendAs(other.id, other.apiKey)).status === 401);
    assert.equal((await sendAs(other.id, 'new-key')).status, 202);
});

test('a batch is all or nothing, and the error says which message is wrong', async () => {
    const before = await count();
    const wrong = await post('/v1/send-batch', { subject: 'Hi', emails: [{ to: 'a@example.com' }, { to: 'nobody' }] });
    assert.equal(wrong.status, 400);
    assert.deepEqual(wrong.json, { error: 'Invalid email format', code: 'invalid_email', index: 1, recipient: 'nobody' });
    assert.equal((await post('/v1/send-batch', { emails: [] })).status, 400);
    assert.equal((await post('/v1/send-batch', { ...EMAIL, emails: Array(101).fill({}) })).status, 400);
    assert.equal(await count(), before);

    const right = await post('/v1/send-batch', { subject: 'Hi', emails: [{ to: 'a@example.com' }, { to: 'b@example.com', subject: 'Own' }] });
    assert.equal(right.status, 202);
    assert.equal(right.json.count, 2);
    assert.equal((await job(right.json.ids[0])).payload.subject, 'Hi');
    assert.equal((await job(right.json.ids[1])).payload.subject, 'Own');
});

test('simultaneous requests with one idempotency key save one message, also in batches', async () => {
    const key = { 'x-idempotency-key': 'order-1' };
    const answers = await Promise.all(Array.from({ length: 20 }, () => send(EMAIL, key)));
    const accepted = answers.filter(answer => answer.status === 202);
    assert.equal(accepted.length, 1);
    for (const answer of answers.filter(answer => answer.status !== 202)) {
        assert.equal(answer.status, 409);
        assert.equal(answer.json.code, 'idempotency_key_exists');
        assert.equal(answer.json.id, accepted[0]?.json.id);
    }

    const before = await count();
    const batch = () => post('/v1/send-batch', { ...EMAIL, emails: [{}, {}, {}] }, { 'x-idempotency-key': 'batch-1' });
    const first = await batch();
    assert.equal(first.status, 202);
    const repeated = await batch();
    assert.equal(repeated.status, 409);
    assert.equal(repeated.json.id, first.json.ids[0]);
    assert.equal(await count(), before + 3);

    await backend.db.query('UPDATE idempotency_keys SET expires_at = NOW()');
    assert.equal((await send(EMAIL, key)).status, 202);
});

test('a member cannot read the list of suppressed recipients, and only the owner changes it', async () => {
    const token = await backend.createUser(workspace, 'member');
    const body = { identifier: 'ana@example.com' };
    const answers = await Promise.all([
        backend.request('GET', '/api/suppression/stats', { token }), backend.request('POST', '/api/suppression/check', { token, body }),
        backend.request('POST', '/api/suppression', { token, body }), backend.request('DELETE', '/api/suppression', { token, body })
    ]);
    assert.deepEqual(answers.map(({ status }) => status), [403, 403, 403, 403]);
});

test('a suppressed recipient is rejected whatever the capital letters', async () => {
    const token = await backend.createOwnerToken(workspace);
    const admin = await backend.createUser(workspace, 'admin');
    for (const method of ['POST', 'DELETE']) {
        const { status } = await backend.request(method, '/api/suppression', { token: admin, body: { identifier: 'x@example.com' } });
        assert.equal(status, 403, `the list is for every workspace: ${method}`);
    }
    const change = (method: string) => backend.request(method, '/api/suppression', { token, body: { identifier: 'gone@example.COM' } });
    const count = async () => (await backend.request('GET', '/api/suppression/stats', { token })).json.totalCount;
    const before = await count();
    const answers = await Promise.all([change('POST'), change('POST')]);
    assert.deepEqual(answers.map(({ status }) => status), [200, 200]);
    assert.equal(await count(), before + 1, 'each recipient is there once');

    const single = await send({ ...EMAIL, to: 'GONE@example.com' });
    assert.equal(single.status, 403);
    assert.equal(single.json.code, 'suppression_list');
    assert.equal((await post('/v1/send-batch', { ...EMAIL, emails: [{}, { to: 'gone@example.com' }] })).status, 403);

    assert.equal((await change('DELETE')).status, 200);
    assert.equal((await send({ ...EMAIL, to: 'gone@example.com' })).status, 202);
});

test('templates, routing rules and schedules are applied, and their changes are seen without a restart', async () => {
    const { rows: [template] } = await backend.db.query(
        "INSERT INTO templates (name, subject, content_html) VALUES ('T', 'From template', '<p>v1</p>') RETURNING id"
    );
    const withTemplate = async () => (await job((await send({ to: EMAIL.to, templateId: template.id })).json.id)).payload;
    assert.deepEqual(await withTemplate(), { to: EMAIL.to, type: 'EMAIL', subject: 'From template', body: '<p>v1</p>' });
    const token = await backend.createOwnerToken(workspace);
    await backend.request('PUT', `/api/templates/${template.id}`, { token, body: { content_html: '<p>v2</p>' } });
    await backend.until(async () => (await withTemplate()).body === '<p>v2</p>');

    await backend.db.query(`
        INSERT INTO email_providers_config (workspace_id, identifier, priority, credentials_enc)
        VALUES ($1, 'test:a', 1, 'x')`, [workspace.id]);
    await backend.db.query(`
        INSERT INTO adapter_routing_rules (workspace_id, name, field_path, match_type, match_value, adapters)
        VALUES ($1, 'R', 'data.country', 'exact', 'CO', '[{"adapter":"test:a","priority":1}]')`, [workspace.id]);
    const adapterFor = async (message: object) => (await job((await send({ ...EMAIL, ...message })).json.id)).provider_identifier;
    await backend.until(async () => await adapterFor({ data: { country: 'CO' } }) === 'test:a');
    assert.equal(await adapterFor({ data: { country: 'US' } }), null);
    assert.equal(await adapterFor({ adapterId: 'test:a' }), 'test:a');

    const at = async (scheduledAt: string) => (await job((await send({ ...EMAIL, scheduledAt })).json.id)).scheduled_at as Date;
    assert.ok(Math.abs((await at('2020-01-01T00:00:00Z')).getTime() - Date.now()) < 60_000);
    const later = new Date(Date.now() + 3_600_000);
    assert.equal((await at(later.toISOString())).getTime(), later.getTime());
});

test('500 simultaneous requests are all saved, each one once', async () => {
    const before = await count();
    const answers = await Promise.all(Array.from({ length: 500 }, () => send(EMAIL)));
    assert.ok(answers.every(answer => answer.status === 202));
    assert.equal(new Set(answers.map(answer => answer.json.id)).size, 500);
    assert.equal(await count(), before + 500);
});

test('a message that PostgreSQL rejects does not affect the others of its group, with and without a key', async () => {
    await backend.db.query("ALTER TABLE email_queue ADD CONSTRAINT test_poison CHECK (payload->>'poison' IS NULL)");
    const before = await count();
    const answers = await Promise.all(Array.from({ length: 60 }, (_, index) =>
        send(index % 20 === 0 ? { ...EMAIL, poison: 'x' } : EMAIL, index % 2 ? { 'x-idempotency-key': `mixed-${index % 10}` } : {})));
    const statuses = answers.map(answer => answer.status);
    assert.equal(statuses.filter(status => status === 500).length, 3);
    assert.equal(statuses.filter(status => status === 202).length, 27 + 5); // Without a key, and one for each of the 5 keys.
    assert.equal(statuses.filter(status => status === 409).length, 25);
    assert.equal(await count(), before + 32);
});

test('a message answered 202 is saved even when PostgreSQL cuts the connections in the middle', async () => {
    const cut = async () => (await backend.db.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = $1', ['client backend']
    ).catch(() => ({ rowCount: 0 }))).rowCount ?? 0;
    let cuts = 0;
    const answers: ({ status: number; json: { id?: string } } | undefined)[] = [];
    for (let wave = 0; wave < 5; wave++) {
        const sends = Promise.all(Array.from({ length: 60 }, (_, index) => send({ ...EMAIL, to: `cut-${wave}-${index}@example.com` }).catch(() => undefined)));
        cuts += await cut();
        answers.push(...await sends);
    }
    assert.ok(cuts > 0, 'the connections of the backend were cut');
    for (const answer of answers) assert.ok(!answer || [202, 500, 503].includes(answer.status), `answer ${answer?.status}`);
    const accepted = answers.flatMap(answer => answer?.status === 202 && answer.json.id ? [answer.json.id] : []);
    assert.ok(accepted.length > 0);
    // The connections of this test were cut too, so the first query can fail.
    const saved = await backend.until(async () => (await backend.db.query(
        'SELECT COUNT(*)::int AS count FROM email_queue WHERE request_id = ANY($1)', [accepted]
    ).catch(() => undefined))?.rows[0].count as number | undefined);
    assert.equal(saved, accepted.length, 'every accepted message is in the queue');
});
