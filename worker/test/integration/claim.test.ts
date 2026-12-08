import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AdapterDirectory } from '../../src/adapters/directory.ts';
import type { QuotaCounter } from '../../src/adapters/quota.ts';
import { Delivery } from '../../src/delivery/delivery.ts';
import type { JobLog } from '../../src/delivery/job-log.ts';
import { JobQueue } from '../../src/delivery/queue.ts';
import { createLogger } from '@thormail/shared/logger';
import { createEnvironment } from './environment.ts';

let env: Awaited<ReturnType<typeof createEnvironment>>;
let queue: JobQueue;

// Without a worker, so the tests decide when each thing happens.
before(async () => {
    env = await createEnvironment();
    queue = new JobQueue(env.db);
});
after(() => env?.close());

/** Delivers with one adapter that counts its messages. Only the queue is real. */
function createDelivery() {
    const sent: unknown[] = [];
    const adapter = { identifier: 'test:fake', adapter: { sendMail: async (message: unknown) => { sent.push(message); return { success: true }; } } };
    const delivery = new Delivery({
        queue,
        directory: { get: async () => [adapter], waitMs: () => 0 } as unknown as AdapterDirectory,
        quota: { take: async () => true } as unknown as QuotaCounter,
        log: { record: () => undefined } as unknown as JobLog,
        logger: createLogger({ service: 'test', level: 'error', write: () => undefined }),
        maxAttempts: 3
    });
    return { delivery, sent };
}

test('a worker takes the oldest messages of all its workspaces, and never one of another', async () => {
    const [first, second, other] = await Promise.all([env.createWorkspace(), env.createWorkspace(), env.createWorkspace()]);
    const ages: [string, number][] = [[first, 5], [second, 4], [first, 3], [second, 2], [other, 9], [first, -60]];
    const ids = await Promise.all(ages.map(async ([workspace, seconds]) => {
        const id = await env.enqueue(workspace);
        await env.db.query('UPDATE email_queue SET scheduled_at = NOW() - make_interval(secs => $2) WHERE id = $1', [id, seconds]);
        return id;
    }));
    const claim = async (limit: number) => (await queue.claim([first, second], limit)).map(job => job.id);
    assert.deepEqual(await claim(3), ids.slice(0, 3));
    assert.deepEqual(await claim(3), ids.slice(3, 4));
    assert.deepEqual(await claim(3), []);
});

test('two claims at the same time never take the same message', async () => {
    const workspace = await env.createWorkspace();
    await Promise.all(Array.from({ length: 40 }, () => env.enqueue(workspace)));
    const claimed = (await Promise.all(Array.from({ length: 8 }, () => queue.claim([workspace], 5)))).flat();
    while (claimed.length < 40) {
        const more = await queue.claim([workspace], 5);
        assert.notEqual(more.length, 0);
        claimed.push(...more);
    }
    assert.equal(new Set(claimed.map(job => job.id)).size, 40);
});

test('a worker that was slow does not send a message that went back to the queue', async () => {
    const workspace = await env.createWorkspace();
    const longAgo = Date.now() - 2 * 60_000;
    const { delivery, sent } = createDelivery();

    const lostId = await env.enqueue(workspace);
    const [lost] = await queue.claim([workspace], 1);
    await env.db.query("UPDATE email_queue SET status = 'pending', locked_at = NULL WHERE id = $1", [lostId]);
    const [taken] = await queue.claim([workspace], 1);
    assert.equal(await delivery.deliver(lost!, longAgo), 'lost');
    assert.equal(sent.length, 0);

    assert.equal(await delivery.deliver(taken!, longAgo), 'sent');
    assert.equal(sent.length, 1);
    assert.equal((await env.job(lostId)).status, 'completed');
});
