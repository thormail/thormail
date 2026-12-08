import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createEnvironment } from './environment.ts';

let env: Awaited<ReturnType<typeof createEnvironment>>;

before(async () => {
    env = await createEnvironment();
    env.startWorker({ CONCURRENCY: '3', BATCH_SIZE: '100' });
    await env.until(async () => (await env.db.query('SELECT 1 FROM worker_nodes')).rowCount === 1);
});
after(() => env?.close());

test('when the suppression list cannot be read, nothing is sent and the jobs return to the queue', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake');
    await env.db.query('ALTER TABLE suppressed_recipients RENAME TO hidden');
    const id = await env.enqueue(workspace);
    await env.until(async () => env.output().includes('The queue cannot be read'));
    await env.until(async () => (await env.job(id)).status === 'pending');
    assert.equal((await env.sent()).length, 0);

    await env.db.query('ALTER TABLE hidden RENAME TO suppressed_recipients');
    await env.until(async () => (await env.job(id)).status === 'completed');
    assert.equal((await env.job(id)).attempts, 1);
});

test('a slow message does not stop the others, and never more than CONCURRENCY are sent at the same time', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { delayMs: 8_000 });
    await env.configure(workspace, 'test:fake_2', { delayMs: 100 });
    const before = (await env.sent()).length;
    const started = async () => (await env.sent()).length - before;

    const slow = await env.enqueue(workspace, {}, 'test:fake');
    await env.until(async () => await started() === 1);
    const fast = await Promise.all(Array.from({ length: 12 }, () => env.enqueue(workspace, {}, 'test:fake_2')));
    await env.until(async () => (await Promise.all(fast.map(env.job))).every(job => job.status === 'completed'), 6_000);
    assert.equal((await env.job(slow)).status, 'processing');

    await env.db.query(`
        INSERT INTO email_queue (workspace_id, payload, provider_identifier)
        SELECT $1, '{"to":"user@example.com"}', 'test:fake' FROM generate_series(1, 40)
    `, [workspace]);
    await env.until(async () => await started() === 15);
    // That nothing more starts can only be seen by waiting: a time longer than the worker needs to claim more.
    await new Promise(resolve => { setTimeout(resolve, 1_500); });
    assert.equal(await started(), 15, 'one slow message and two more');
    const { rows } = await env.db.query("SELECT COUNT(*)::int AS count FROM email_queue WHERE status = 'processing'");
    assert.ok(rows[0].count < 20, 'the other jobs stay free for other workers');
});
