import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createLogger } from '@thormail/shared/logger';
import { Partitions } from '../../src/database/partitions.ts';
import { Cleaner } from '../../src/maintenance/cleaner.ts';
import { startBackend } from './helpers.ts';

const URL = 'https://app.example.com/status?token=secret';
const EMAIL = { to: 'user@example.com', subject: 'Hello', body: 'Hi' };

let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: { id: string; apiKey: string };
let owner: string;

before(async () => {
    backend = await startBackend();
    workspace = await backend.createWorkspace();
    owner = await backend.createOwnerToken(workspace);
});
after(() => backend?.stop());

const post = (path: string, body: object, extra = {}) =>
    backend.request('POST', path, { body, headers: { 'x-workspace-id': workspace.id, 'x-api-key': workspace.apiKey, ...extra } });
const send = async (message: object = {}) => (await post('/v1/send', { ...EMAIL, webhookUrl: URL, ...message })).json.id as string;
const eventsOf = async (id: string) => (await backend.db.query<{ event: string; webhook_url: string; adapter_id: string | null }>(
    'SELECT event, webhook_url, adapter_id FROM status_events WHERE request_id = $1 ORDER BY id', [id]
)).rows;
const namesOf = async (id: string) => (await eventsOf(id)).map(({ event }) => event);
const change = (id: string, status: string) => backend.db.query('UPDATE email_queue SET status = $2 WHERE request_id = $1', [id, status]);
const queueId = async (id: string) => (await backend.db.query<{ id: string }>('SELECT id FROM email_queue WHERE request_id = $1', [id])).rows[0]!.id;

test('the address is saved apart from the content, in single sends and in batches', async () => {
    const id = await send({ webhookUrl: 'https://App.example.com/a#b' });
    const { rows: [job] } = await backend.db.query('SELECT payload, webhook_url FROM email_queue WHERE request_id = $1', [id]);
    assert.equal(job.webhook_url, 'https://app.example.com/a');
    assert.equal(JSON.stringify(job.payload).includes('webhook'), false, 'the adapters and the dashboard do not see it');

    const { json } = await post('/v1/send-batch', {
        subject: 'Hello', body: 'Hi', webhookUrl: URL, emails: [{ to: 'a@example.com' }, { to: 'b@example.com', webhookUrl: 'https://other.example.com/' }, { to: 'c@example.com', webhookUrl: null }]
    });
    const { rows } = await backend.db.query('SELECT request_id, webhook_url FROM email_queue WHERE request_id = ANY($1)', [json.ids]);
    assert.deepEqual(json.ids.map((item: string) => rows.find(row => row.request_id === item).webhook_url), [URL, 'https://other.example.com/', null]);

    const wrong = await post('/v1/send-batch', { ...EMAIL, emails: [{ to: 'a@example.com' }, { to: 'b@example.com', webhookUrl: 'https://localhost' }] });
    assert.deepEqual([wrong.status, wrong.json.code, wrong.json.index], [400, 'invalid_webhook_url', 1]);
});

test('each new result is one event, and the steps in between are none', async () => {
    const id = await send();
    for (const status of ['processing', 'pending', 'processing']) await change(id, status);
    assert.deepEqual(await namesOf(id), []);
    for (const status of ['completed', 'completed', 'delivered', 'opened', 'opened', 'clicked', 'complained', 'bounced', 'rejected', 'failed', 'suppressed', 'discarded']) await change(id, status);
    assert.deepEqual(await namesOf(id), ['sent', 'delivered', 'opened', 'clicked', 'complained', 'bounced', 'rejected', 'failed', 'suppressed', 'discarded']);

    const silent = await send({ webhookUrl: undefined });
    await change(silent, 'completed');
    assert.deepEqual(await namesOf(silent), []);
});

test('a user who cancels, empties the queue or sends again, and a message that waited too long, also give their events', async () => {
    const cancelled = await send();
    assert.equal((await backend.request('POST', `/api/queue/jobs/${await queueId(cancelled)}/discard`, { token: owner })).status, 200);
    assert.deepEqual(await namesOf(cancelled), ['discarded']);
    const cleared = await send();
    assert.equal((await backend.request('POST', '/api/queue/clear', { token: owner })).status, 200);
    assert.deepEqual(await namesOf(cleared), ['discarded']);

    const again = await send();
    await change(again, 'failed');
    assert.equal((await backend.request('POST', `/api/queue/jobs/${await queueId(again)}/retry`, { token: owner })).status, 200);
    await change(again, 'completed');
    assert.deepEqual(await namesOf(again), ['failed', 'sent'], 'the same message can have a second result');

    const old = await send();
    await backend.db.query("UPDATE email_queue SET scheduled_at = NOW() - INTERVAL '4 days' WHERE request_id = $1", [old]);
    await new Cleaner(backend.db).expirePending();
    assert.deepEqual(await namesOf(old), ['failed']);
});

test('a change that is undone leaves no event, and two workspaces with one address are two destinations', async () => {
    const id = await send();
    const client = await backend.db.connect();
    try {
        await client.query('BEGIN');
        await client.query("UPDATE email_queue SET status = 'completed' WHERE request_id = $1", [id]);
        await client.query('ROLLBACK');
    } finally {
        client.release();
    }
    assert.deepEqual(await namesOf(id), []);

    const other = await backend.createWorkspace();
    const { json } = await backend.request('POST', '/v1/send', { body: { ...EMAIL, webhookUrl: URL }, headers: { 'x-workspace-id': other.id, 'x-api-key': other.apiKey } });
    await change(id, 'completed');
    await change(json.id, 'completed');
    const { rows } = await backend.db.query('SELECT COUNT(DISTINCT destination)::int AS count FROM status_events WHERE request_id = ANY($1)', [[id, json.id]]);
    assert.equal(rows[0].count, 2);
});

test('the events are also saved in the partitions that the maintenance creates with rows inside, and after a message moves to another day', async () => {
    const DAY_MS = 86_400_000;
    const partitions = new Partitions({ pool: backend.db, logger: createLogger({ service: 'test', level: 'error' }) });
    const partitionOf = async (id: string) => (await backend.db.query<{ name: string }>('SELECT tableoid::regclass::text AS name FROM email_queue WHERE request_id = $1', [id])).rows[0]!.name;
    const later = new Date(Date.now() + 20 * DAY_MS);
    const id = await send({ scheduledAt: later.toISOString() });
    assert.equal(await partitionOf(id), 'email_queue_default');
    await partitions.maintain(new Date(later.getTime() - DAY_MS));
    const created = await partitionOf(id);
    assert.notEqual(created, 'email_queue_default');
    await change(id, 'failed');
    assert.deepEqual(await namesOf(id), ['failed']);

    assert.equal((await backend.request('POST', `/api/queue/jobs/${await queueId(id)}/retry`, { token: owner })).status, 200);
    assert.notEqual(await partitionOf(id), created);
    await change(id, 'completed');
    assert.deepEqual(await namesOf(id), ['failed', 'sent']);
});

test('an event that nobody received in a day leaves, and the history of the message says it without the address', async () => {
    const [old, recent] = [await send(), await send()];
    for (const id of [old, recent]) await change(id, 'completed');
    await backend.db.query("UPDATE status_events SET id = uuidv7(INTERVAL '-25 hours') WHERE request_id = $1", [old]);
    await backend.db.query("UPDATE status_events SET id = uuidv7(INTERVAL '-23 hours') WHERE request_id = $1", [recent]);
    const { rows: [event] } = await backend.db.query('SELECT destination FROM status_events WHERE request_id = $1', [recent]);
    await backend.db.query(`
        INSERT INTO status_destinations (id, claim, claimed_until, batch_size) VALUES ($1, gen_random_uuid(), NOW(), 10), (gen_random_uuid(), gen_random_uuid(), NOW(), 10)
    `, [event.destination]);

    assert.equal(await new Cleaner(backend.db).expireStatusEvents(), 1);
    assert.deepEqual([await namesOf(old), await namesOf(recent)], [[], ['sent']]);
    const { rows } = await backend.db.query("SELECT error FROM worker_logs WHERE queue_id = $1 AND status = 'status_webhook_failed'", [await queueId(old)]);
    assert.deepEqual(rows, [{ error: 'app.example.com did not receive "sent" in 24 hours' }]);
    assert.deepEqual((await backend.db.query('SELECT id FROM status_destinations')).rows, [{ id: event.destination }], 'a destination without events is forgotten');
});
