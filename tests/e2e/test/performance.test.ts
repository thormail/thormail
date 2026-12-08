import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { countMail, createWorkspace, install, SMTP, SMTP_ADAPTER, type TestWorkspace, until } from './thormail.ts';

/** The limits are far from the usual times. They find a change that makes it many times slower, also in a slow computer. */
const MESSAGES = 3_000;
const MAX_ACCEPT_MS = 15_000;
const MAX_DELIVERY_MS = 120_000;

let workspace: TestWorkspace;
before(async () => {
    const smtp = await install(SMTP_ADAPTER.name, SMTP_ADAPTER.version);
    workspace = await createWorkspace('Performance');
    await workspace.connect(smtp, SMTP);
});

test(`${MESSAGES} messages are accepted fast and delivered once each`, async context => {
    const subject = `performance-${Date.now()}`;
    const batches = Array.from({ length: MESSAGES / 100 }, (_, batch) => ({
        subject, body: '<p>{{n}}</p>', emails: Array.from({ length: 100 }, (_, n) => ({ to: `p${batch}-${n}@example.com`, data: { n } }))
    }));
    const start = performance.now();
    const answers = await Promise.all(batches.map(batch => workspace.sendBatch(batch)));
    const acceptedMs = performance.now() - start;
    assert.ok(answers.every(({ status }) => status === 202));
    assert.ok(acceptedMs < MAX_ACCEPT_MS, `${Math.round(acceptedMs)} ms to accept them`);

    await until('the delivery of all of them', async () => await countMail(subject) >= MESSAGES, MAX_DELIVERY_MS);
    const deliveredMs = performance.now() - start;
    context.diagnostic(`accepted in ${Math.round(acceptedMs)} ms, delivered in ${Math.round(deliveredMs)} ms`);
    const { pending, processing } = await until('the results', async () => {
        const stats = await workspace.manage('GET', '/api/queue/stats?range=today');
        return stats.completed === MESSAGES && stats;
    }, 45_000);
    assert.deepEqual([pending, processing, await countMail(subject)], [0, 0, MESSAGES]);
});

test('the status of a message is answered in milliseconds while the queue has thousands', async () => {
    const { json } = await workspace.send({ to: 'status@example.com', subject: 'status' });
    const times: number[] = [];
    for (let index = 0; index < 100; index++) {
        const start = performance.now();
        await workspace.status(json.id);
        times.push(performance.now() - start);
    }
    const median = times.sort((a, b) => a - b)[50] ?? Infinity;
    assert.ok(median < 100, `${median} ms`);
});
