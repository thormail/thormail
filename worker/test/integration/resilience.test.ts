import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createEnvironment } from './environment.ts';

let env: Awaited<ReturnType<typeof createEnvironment>>;

before(async () => { env = await createEnvironment(); });
after(() => env?.close());

/** What the backend does every minute: a job of a worker that died goes back to the queue after 5 minutes. */
const recover = () => env.db.query(`
    UPDATE email_queue SET status = 'pending', locked_at = NULL, updated_at = NOW()
    WHERE status = 'processing' AND locked_at < NOW() - INTERVAL '5 minutes'
`);
const everyId = async (ids: string[]) => {
    const sent = new Set((await env.sent()).map(({ message }) => message.idempotencyKey));
    return ids.filter(id => !sent.has(id));
};
const allCompleted = async (ids: string[]) => {
    const { rows } = await env.db.query("SELECT COUNT(*)::int AS count FROM email_queue WHERE id = ANY($1) AND status = 'completed'", [ids]);
    return rows[0].count === ids.length;
};

test('when PostgreSQL cuts every connection while messages are sent, none is lost', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { delayMs: 50 });
    const ids = await Promise.all(Array.from({ length: 150 }, () => env.enqueue(workspace)));
    const worker = env.startWorker({ CONCURRENCY: '10', WORKER_ID: 'cut' });
    await env.until(async () => (await env.sent()).length > 20);
    for (let cut = 0; cut < 3; cut++) {
        await env.db.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()');
        await new Promise(resolve => { setTimeout(resolve, 500); });
    }
    await env.until(async () => {
        await env.db.query("UPDATE email_queue SET locked_at = NOW() - INTERVAL '6 minutes' WHERE id = ANY($1) AND status = 'processing'", [ids]).catch(() => undefined);
        await recover().catch(() => undefined);
        return allCompleted(ids);
    }, 90_000);
    assert.deepEqual(await everyId(ids), [], 'every message reached the provider');
    await worker.stop();
});

test('a worker that dies without warning loses no message: another one sends them', async () => {
    const workspace = await env.createWorkspace();
    await env.configure(workspace, 'test:fake', { delayMs: 300 });
    const ids = await Promise.all(Array.from({ length: 40 }, () => env.enqueue(workspace)));
    const dying = env.startWorker({ CONCURRENCY: '5', WORKER_ID: 'dying' });
    await env.until(async () => (await env.db.query("SELECT 1 FROM email_queue WHERE id = ANY($1) AND status = 'processing'", [ids])).rowCount! > 0);
    await dying.kill();
    const stuck = (await env.db.query("SELECT id FROM email_queue WHERE id = ANY($1) AND status = 'processing'", [ids])).rows;
    assert.ok(stuck.length > 0, 'it died in the middle of its work');

    const other = env.startWorker({ CONCURRENCY: '5', WORKER_ID: 'other' });
    await env.db.query("UPDATE email_queue SET locked_at = NOW() - INTERVAL '6 minutes' WHERE id = ANY($1) AND status = 'processing'", [ids]);
    await recover();
    await env.until(() => allCompleted(ids), 60_000);
    assert.deepEqual(await everyId(ids), []);
    await other.stop();
});
