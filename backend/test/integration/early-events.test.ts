import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createCredentialsCipher } from '@thormail/shared/credentials';
import { createLogger } from '@thormail/shared/logger';
import { hashProviderMessage } from '@thormail/shared/provider-message';
import { startNpmRegistry } from '../../../shared/test/npm-registry.ts';
import { EarlyEvents } from '../../src/webhooks/early-events.ts';
import { startBackend, type Workspace } from './helpers.ts';

/** An adapter whose provider sends the results as they are. */
const CODE = `
export default class {
    static getMetadata() { return { name: 'Quick', description: 'A test' }; }
    static getConfigSchema() { return []; }
    async sendMail() { return { success: true }; }
    async validateConfig() { return { success: true }; }
    async webhook(event) { return event.results; }
}`;
const NAME = 'thormail-adapter-quick';

let npm: Awaited<ReturnType<typeof startNpmRegistry>>;
let backend: Awaited<ReturnType<typeof startBackend>>;
let identifier: string;

before(async () => {
    npm = await startNpmRegistry();
    await npm.publish(NAME, '1.0.0', CODE);
    backend = await startBackend({ NPM_REGISTRY: npm.url });
    const token = await backend.createOwnerToken(await backend.createWorkspace());
    const { json: { analysis } } = await backend.request('POST', '/api/modules/analyze', { token, body: { packageName: NAME, version: '1.0.0' } });
    await backend.request('POST', '/api/modules/install-final', { token, body: { packageName: NAME, tempPath: analysis.tempPath } });
    const { json: { modules } } = await backend.request('GET', '/api/modules/installed', { token });
    identifier = modules[0].adapterKey;
});
after(async () => {
    await backend?.stop();
    npm?.close();
});

async function connect(): Promise<Workspace> {
    const workspace = await backend.createWorkspace();
    await backend.db.query('INSERT INTO email_providers_config (workspace_id, identifier, credentials_enc, is_active) VALUES ($1, $2, $3, false)',
        [workspace.id, identifier, createCredentialsCipher('a'.repeat(64)).encrypt('{}')]);
    return workspace;
}

/** A message that a worker is sending. `save` is what the worker does after the provider accepts it. */
async function sending(workspace: Workspace, to = `${crypto.randomUUID()}@example.com`) {
    const { rows: [job] } = await backend.db.query<{ id: string; request_id: string }>(`
        INSERT INTO email_queue (workspace_id, payload, status, scheduled_at, locked_at, request_id, webhook_url)
        VALUES ($1, jsonb_build_object('to', $2::text), 'processing', NOW(), NOW(), gen_random_uuid(), 'https://app.example.com/') RETURNING id, request_id
    `, [workspace.id, to]);
    const messageId = crypto.randomUUID();
    return {
        to,
        messageId,
        save: () => backend.db.query("UPDATE email_queue SET status = 'completed', provider_identifier = $2, message_id_hash = $3 WHERE id = $1",
            [job!.id, identifier, hashProviderMessage({ workspaceId: workspace.id, identifier, messageId })]),
        status: async () => (await backend.db.query('SELECT status FROM email_queue WHERE id = $1', [job!.id])).rows[0].status as string,
        history: async () => (await backend.db.query('SELECT status, metadata FROM worker_logs WHERE queue_id = $1 ORDER BY id', [job!.id])).rows,
        told: async () => (await backend.db.query('SELECT event FROM status_events WHERE queue_id = $1 ORDER BY id', [job!.id])).rows.map(row => row.event)
    };
}

const notify = async (workspace: Workspace, results: object[], extra = {}) =>
    (await backend.request('POST', `/api/v1/webhooks/${workspace.id}/${identifier}`, { body: { results, ...extra } })).json.results;
const waiting = async (workspace: Workspace) =>
    (await backend.db.query('SELECT COUNT(*)::int AS count FROM early_provider_events WHERE workspace_id = $1', [workspace.id])).rows[0].count as number;

test('a result that arrives before the worker saves the send is not lost', async () => {
    const workspace = await connect();
    const message = await sending(workspace);
    assert.deepEqual(await notify(workspace, [{ messageId: message.messageId, status: 'DELIVERED' }], { note: 'from the provider' }),
        [{ status: 'ok', adapter_status: 'DELIVERED', messageId: message.messageId }]);
    assert.equal(await message.status(), 'processing', 'the worker is still the one that decides');

    await message.save();
    await backend.until(async () => await message.status() === 'delivered');
    assert.deepEqual(await message.told(), ['sent', 'delivered'], 'the application knows it too');
    const [event] = await message.history();
    assert.deepEqual([event.status, event.metadata.webhook_event.note], ['webhook_accepted', 'from the provider']);
    await backend.until(async () => await waiting(workspace) === 0);
});

test('several early results end in the one that says more, and each one is once in the history', async () => {
    const workspace = await connect();
    const message = await sending(workspace);
    await notify(workspace, ['OPENED', 'DELIVERED', 'CLICKED'].map(status => ({ messageId: message.messageId, status })));
    await message.save();
    await backend.until(async () => await waiting(workspace) === 0);
    assert.equal(await message.status(), 'clicked');
    assert.deepEqual((await message.history()).map(({ status }) => status), ['webhook_opened', 'webhook_accepted', 'webhook_clicked']);
});

test('an early rejection blocks the address', async () => {
    const workspace = await connect();
    const message = await sending(workspace);
    await notify(workspace, [{ messageId: message.messageId, status: 'REJECTED' }]);
    await message.save();
    await backend.until(async () => await message.status() === 'rejected');
    const token = await backend.createOwnerToken(workspace);
    const { json } = await backend.request('POST', '/api/suppression/check', { token, body: { identifier: message.to } });
    assert.equal(json.suppressed, true);
});

test('what cannot be of ThorMail is not saved', async () => {
    const workspace = await connect();
    const [unknown] = await notify(workspace, [{ messageId: 'of another program', status: 'DELIVERED' }]);
    assert.deepEqual([unknown.status, unknown.reason], ['ignored', 'not_found'], 'nothing is being sent, so no message can be its own');
    assert.equal(await waiting(workspace), 0);

    const busy = await connect();
    await sending(busy);
    await notify(workspace, [{ messageId: 'of another program', status: 'DELIVERED' }]);
    assert.equal(await waiting(workspace), 0, 'what another workspace sends does not count');
});

test('a result of another program waits only while the messages of its moment are being sent', async () => {
    const workspace = await connect();
    const message = await sending(workspace);
    await notify(workspace, [{ messageId: 'of another program', status: 'DELIVERED' }]);
    await backend.until(async () => (await backend.db.query(
        'SELECT 1 FROM early_provider_events WHERE workspace_id = $1 AND next_attempt_at > created_at', [workspace.id]
    )).rowCount);
    await sending(workspace); // It started after the result arrived, so the result is not of it.
    await message.save();
    await backend.until(async () => await waiting(workspace) === 0);
});

test('after a long stop of the backend, a result is tried before it leaves', async () => {
    const workspace = await connect();
    const message = await sending(workspace);
    await notify(workspace, [{ messageId: message.messageId, status: 'DELIVERED' }]);
    // In one transaction: the backend sees the message saved and the result already old.
    const client = await backend.db.connect();
    try {
        await client.query('BEGIN');
        await client.query("UPDATE early_provider_events SET created_at = NOW() - INTERVAL '2 hours', next_attempt_at = NOW() WHERE workspace_id = $1", [workspace.id]);
        await client.query("UPDATE email_queue SET status = 'completed', message_id_hash = $2 WHERE workspace_id = $1",
            [workspace.id, hashProviderMessage({ workspaceId: workspace.id, identifier, messageId: message.messageId })]);
        await client.query('COMMIT');
    } finally {
        client.release();
    }
    await backend.until(async () => await message.status() === 'delivered');
});

test('a result that cannot be applied does not stop the ones behind it, and leaves in the end', async () => {
    const workspace = await connect();
    const [broken, good] = [await sending(workspace), await sending(workspace)];
    for (const { messageId } of [broken, good]) await notify(workspace, [{ messageId, status: 'DELIVERED' }]);
    await backend.db.query(`
        CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END; $$;
        CREATE TRIGGER refuse BEFORE INSERT ON worker_logs FOR EACH ROW WHEN (NEW."to" = '${broken.to}') EXECUTE FUNCTION refuse();
    `);
    await broken.save();
    await good.save();
    await backend.until(async () => await good.status() === 'delivered');
    assert.deepEqual([await broken.status(), await waiting(workspace)], ['completed', 1], 'nothing of it is half done, and it is tried again');
    assert.deepEqual(await broken.history(), []);

    // It is not tried for ever.
    const { rows: [kept] } = await backend.db.query("UPDATE early_provider_events SET created_at = NOW() - INTERVAL '11 minutes', next_attempt_at = NOW() WHERE workspace_id = $1 RETURNING *", [workspace.id]);
    await backend.until(async () => await waiting(workspace) === 0);

    await backend.db.query('DROP FUNCTION refuse CASCADE');
    await backend.db.query(`
        INSERT INTO early_provider_events (workspace_id, adapter_id, message_id_hash, adapter_status) VALUES ($1, $2, $3, $4)
    `, [workspace.id, kept.adapter_id, kept.message_id_hash, kept.adapter_status]);
    await backend.until(async () => await broken.status() === 'delivered');
});

test('two backends apply each result once', async () => {
    const workspace = await connect();
    const messages = await Promise.all(Array.from({ length: 300 }, () => sending(workspace)));
    // The backend of the tests also looks for them, so there are three at the same time.
    const others = Array.from({ length: 2 }, () => new EarlyEvents({ pool: backend.db, logger: createLogger({ service: 'test', level: 'error' }) }));
    await notify(workspace, messages.map(({ messageId }) => ({ messageId, status: 'DELIVERED' })));
    await backend.db.query(`
        UPDATE email_queue AS job SET status = 'completed', message_id_hash = saved.hash
        FROM (SELECT * FROM unnest($1::text[], $2::text[]) AS pair(recipient, hash)) AS saved
        WHERE job.workspace_id = $3 AND job.payload->>'to' = saved.recipient
    `, [messages.map(({ to }) => to), messages.map(({ messageId }) => hashProviderMessage({ workspaceId: workspace.id, identifier, messageId })), workspace.id]);
    await backend.db.query('UPDATE early_provider_events SET next_attempt_at = NOW() WHERE workspace_id = $1', [workspace.id]);
    await Promise.all(others.map(early => early.apply(async ({ messageIdHash }, client) => {
        await client.query(`
            INSERT INTO worker_logs (queue_id, workspace_id, status) SELECT id, workspace_id, 'webhook_accepted' FROM email_queue WHERE message_id_hash = $1
        `, [messageIdHash]);
    })));
    await backend.until(async () => await waiting(workspace) === 0);
    const { rows } = await backend.db.query('SELECT COUNT(*)::int AS count FROM worker_logs WHERE workspace_id = $1 GROUP BY queue_id', [workspace.id]);
    assert.deepEqual([rows.length, rows.every(({ count }) => count === 1)], [300, true]);
});

test('the space of the results that wait has a limit', async () => {
    const workspace = await connect();
    const message = await sending(workspace);
    await notify(workspace, [{ messageId: message.messageId, status: 'DELIVERED' }], { text: 'x'.repeat(100_000) });
    const { rows: [saved] } = await backend.db.query('SELECT event FROM early_provider_events WHERE workspace_id = $1', [workspace.id]);
    assert.equal(saved.event, null, 'a result without its details is better than none');
    await message.save();
    await backend.until(async () => await message.status() === 'delivered');

    const full = await connect();
    const late = await sending(full);
    await backend.db.query(`
        INSERT INTO early_provider_events (workspace_id, adapter_id, message_id_hash, adapter_status, next_attempt_at)
        SELECT $1, $2, 'other', 'DELIVERED', NOW() + INTERVAL '1 hour' FROM generate_series(1, 10000)
    `, [full.id, identifier]);
    const [refused] = await notify(full, [{ messageId: late.messageId, status: 'DELIVERED' }]);
    assert.deepEqual([refused.status, refused.reason], ['ignored', 'not_found']);
});

test('results that arrive at the same time as the send is saved are never lost', async () => {
    const workspace = await connect();
    const messages = await Promise.all(Array.from({ length: 200 }, () => sending(workspace)));
    await Promise.all(messages.flatMap(({ messageId, save }) => [notify(workspace, [{ messageId, status: 'DELIVERED' }]), save()]));
    await backend.until(async () => (await backend.db.query(
        "SELECT 1 FROM email_queue WHERE workspace_id = $1 AND status <> 'delivered'", [workspace.id]
    )).rowCount === 0);
    const { rows } = await backend.db.query(
        'SELECT queue_id, COUNT(*)::int AS count FROM worker_logs WHERE workspace_id = $1 GROUP BY queue_id', [workspace.id]
    );
    assert.deepEqual([rows.length, rows.every(({ count }) => count === 1)], [200, true], 'each one is once in the history');
});
