import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createEnvironment } from './environment.ts';

let env: Awaited<ReturnType<typeof createEnvironment>>;

before(async () => {
    env = await createEnvironment();
    env.startWorker({ WORKER_ID: 'first', MAX_RETRIES: '2' });
    env.startWorker({ WORKER_ID: 'second', MAX_RETRIES: '2' }, ['--name=Second worker']);
    await env.until(async () => (await env.db.query('SELECT 1 FROM worker_nodes')).rowCount === 2);
});

after(() => env?.close());

const finished = (id: string) => env.until(async () => !['pending', 'processing'].includes((await env.job(id)).status));
const rescheduled = (id: string) => env.until(async () => {
    const job = await env.job(id);
    return job.status === 'pending' && job.delay > 0;
});
const TEMPORARY = { success: false, error: 'busy', isTemporary: true };

test('a message is sent once, with its template filled in', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake');
    const id = await env.enqueue(workspace, { subject: 'Hi {{ name }}', body: '{{#each items}}{{ n }};{{/each}}', data: { name: '{{ items }}', items: [{ n: 1 }, { n: 2 }] } });
    await finished(id);

    const job = await env.job(id);
    assert.equal(job.status, 'completed');
    assert.equal(job.provider_identifier, 'test:fake');
    assert.equal(job.message_id_hash, createHash('sha256').update(`${workspace}-test:fake-test:fake-${id}`).digest('hex'));
    assert.deepEqual(job.response, { id: `test:fake-${id}`, compiled: { subject: 'Hi {{ items }}', body: '1;2;' } });
    assert.deepEqual((await env.events(id)).map(event => event.status), ['received', 'attempt', 'success']);
});

test('the dashboards are told which workspace has changes, with a few signals for many messages', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake');
    const listener = await env.db.connect();
    const signals: string[] = [];
    listener.on('notification', ({ payload }) => { signals.push(payload ?? ''); });
    await listener.query('LISTEN queue_activity');
    try {
        const ids = await Promise.all(Array.from({ length: 50 }, () => env.enqueue(workspace)));
        await env.until(async () => (await Promise.all(ids.map(env.job))).every(job => job.status === 'completed'));
        await env.until(async () => signals.some(signal => signal.includes(workspace)));
        assert.ok(signals.length < 20, `${signals.length} signals`);
    } finally {
        listener.release(true);
    }
});

test('a message without data is sent, and the adapter receives an empty object', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake');
    const id = await env.enqueue(workspace);
    await finished(id);
    assert.equal((await env.job(id)).status, 'completed');
    assert.deepEqual((await env.sent()).find(sent => sent.message.idempotencyKey === id)?.message.data, {});
});

test('a batch that mixes general messages and several specific adapters is delivered completely', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake');
    await env.configure(workspace, 'test:fake_2');
    await env.configure(workspace, 'test:sms');
    const ids = await Promise.all([null, 'test:fake_2', 'test:sms', null, 'test:fake_2', 'test:sms']
        .map(adapter => env.enqueue(workspace, {}, adapter)));
    await Promise.all(ids.map(finished));
    const jobs = await Promise.all(ids.map(id => env.job(id)));
    assert.deepEqual(jobs.map(job => job.status), ids.map(() => 'completed'));
    assert.equal(jobs[1]!.provider_identifier, 'test:fake_2');
    assert.equal(jobs[2]!.provider_identifier, 'test:sms');
    assert.equal((await env.events(ids[1]!)).find(event => event.status === 'attempt')?.is_success, 'true');
});

test('a recipient that enters the suppression list while its messages wait does not receive them', async () => {
    const workspace = await env.createWorkspace();
    const ids = await Promise.all([{ to: ' Gone@Example.com' }, { to: 'gone@example.com', type: 'PUSH' }, { to: 'other@example.com' }]
        .map(payload => env.enqueue(workspace, payload)));
    await env.db.query("INSERT INTO suppressed_recipients (recipient_hash) VALUES (encode(substring(sha256('gone@example.com') FROM 1 FOR 16), 'hex')::uuid)");
    await env.configure(workspace, 'test:fake');
    await Promise.all([ids[0]!, ids[2]!].map(finished));
    assert.deepEqual((await Promise.all(ids.map(id => env.job(id)))).map(job => job.status), ['suppressed', 'pending', 'completed']);
    assert.deepEqual((await env.events(ids[0]!)).map(event => event.status), ['suppressed']);
    assert.ok((await env.sent()).every(({ message }) => message.idempotencyKey !== ids[0]));
});

test('a message only uses adapters of its type', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { priority: 100 });
    await env.configure(workspace, 'test:sms');
    const id = await env.enqueue(workspace, { type: 'SMS' });
    await finished(id);
    assert.equal((await env.job(id)).provider_identifier, 'test:sms');
});

test('a temporary error uses the next adapter, and a permanent error does not', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { priority: 10, answer: 'throw' });
    await env.configure(workspace, 'test:fake_2', { priority: 5 });
    const id = await env.enqueue(workspace);
    await finished(id);
    assert.equal((await env.job(id)).provider_identifier, 'test:fake_2');
    assert.deepEqual((await env.events(id)).map(event => event.status), ['received', 'attempt', 'failover', 'attempt', 'success']);

    const other = await env.createWorkspace();
    await env.configure(other, 'test:fake', { priority: 10, answer: { success: false, error: 'bad address' } });
    await env.configure(other, 'test:fake_2', { priority: 5 });
    const failed = await env.enqueue(other);
    await finished(failed);
    assert.equal((await env.job(failed)).status, 'failed');
    assert.equal((await env.job(failed)).provider_identifier, 'test:fake');
});

test('the results of each hour are counted, with the two workers writing at the same time', async () => {
    const [good, bad] = [await env.createWorkspace(), await env.createWorkspace()];
    await env.configure(good, 'test:fake');
    await env.configure(bad, 'test:fake', { answer: { success: false, error: 'no such address' } });
    const ids = await Promise.all(Array.from({ length: 60 }, (_, index) => env.enqueue(index % 3 ? good : bad)));
    await Promise.all(ids.map(finished));
    const counted = async (workspace: string) => (await env.db.query(
        'SELECT COALESCE(SUM(sent), 0)::int AS sent, COALESCE(SUM(failed), 0)::int AS failed FROM hourly_results WHERE workspace_id = $1', [workspace]
    )).rows[0];
    await env.until(async () => (await counted(good)).sent >= 40 && (await counted(bad)).failed >= 20);
    assert.deepEqual([await counted(good), await counted(bad)], [{ sent: 40, failed: 0 }, { sent: 0, failed: 20 }]);
});

test('a message is tried again until the maximum of attempts, also with a specific adapter', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { answer: TEMPORARY });
    for (const adapter of [null, 'test:fake']) {
        const id = await env.enqueue(workspace, {}, adapter);
        await rescheduled(id);
        const job = await env.job(id);
        assert.equal(job.attempts, 1);
        assert.equal(job.provider_identifier, adapter);
        assert.ok(job.delay > 440 && job.delay < 465, `${job.delay}`);

        await env.db.query('UPDATE email_queue SET scheduled_at = NOW() WHERE id = $1', [id]);
        await finished(id);
        assert.equal((await env.job(id)).status, 'failed');
        assert.equal((await env.events(id)).at(-1)?.status, 'failed_final');
    }
});

test('a message for an adapter that does not exist waits without using up its attempts', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake');
    const id = await env.enqueue(workspace, {}, 'test:unknown');
    await rescheduled(id);
    const job = await env.job(id);
    assert.equal(job.attempts, 0);
    assert.equal(job.provider_identifier, 'test:unknown');
});

test('two workers together never pass the monthly quota, and failed sends do not use it', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { quota: 7 });
    const ids = await Promise.all(Array.from({ length: 30 }, () => env.enqueue(workspace)));
    const statuses = async () => (await Promise.all(ids.map(id => env.job(id)))).map(job => job.status);
    await env.until(async () => (await statuses()).filter(status => status === 'completed').length >= 7);
    // That no more are sent can only be seen by waiting: longer than the workers need to send them all.
    await new Promise(resolve => setTimeout(resolve, 2_000));
    assert.equal((await statuses()).filter(status => status === 'completed').length, 7);

    const failing = await env.createWorkspace();
    await env.configure(failing, 'test:fake', { quota: 5, answer: { success: false, error: 'bad' } });
    await finished(await env.enqueue(failing));
    const usage = () => env.db.query('SELECT quota_usage FROM email_providers_config WHERE workspace_id = $1', [failing]);
    await env.until(async () => (await usage()).rows[0].quota_usage === 0);
});

test('no message is sent twice when two workers share a large queue', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { delayMs: 5 });
    await env.db.query(`
        INSERT INTO email_queue (workspace_id, payload)
        SELECT $1, '{"to":"many@example.com"}' FROM generate_series(1, 1000)
    `, [workspace]);
    const pending = () => env.db.query("SELECT 1 FROM email_queue WHERE workspace_id = $1 AND status <> 'completed'", [workspace]);
    await env.until(async () => (await pending()).rowCount === 0, 60_000);
    const sent = (await env.sent()).filter(entry => entry.message.to === 'many@example.com');
    assert.equal(sent.length, 1000);
    assert.equal(new Set(sent.map(entry => entry.message.idempotencyKey)).size, 1000);
    assert.equal(new Set(sent.map(entry => entry.pid)).size, 2);
});

test('a worker that stops returns its jobs to the queue and leaves the dashboard', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { delayMs: 1_000 });
    const before = (await env.sent()).length;
    const worker = env.startWorker({ WORKER_ID: 'third' });
    const ids = await Promise.all(Array.from({ length: 60 }, () => env.enqueue(workspace)));
    await env.until(async () => (await env.sent()).length > before && worker.output().includes('Worker ready'));
    assert.equal(await worker.stop(), 0);
    assert.equal((await env.db.query("SELECT 1 FROM worker_nodes")).rowCount, 2);
    await env.until(async () => (await Promise.all(ids.map(id => env.job(id)))).every(job => job.status === 'completed'), 60_000);
    const keys = (await env.sent()).map(entry => entry.message.idempotencyKey).filter(key => ids.includes(key));
    assert.equal(keys.length, 60);
});
