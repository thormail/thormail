import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { createLogger } from '@thormail/shared/logger';
import { Scheduler } from '../../src/maintenance/scheduler.ts';

const lines: string[] = [];
const logger = createLogger({ service: 'test', write: line => { lines.push(line); } });

test('a task runs at once and repeats, also after a failure', async context => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const scheduler = new Scheduler(logger);
    let runs = 0;
    scheduler.every(10, 'Fails', async () => { runs++; throw new Error('broken'); });
    for (const expected of [1, 2, 3]) {
        await setImmediate();
        assert.equal(runs, expected);
        context.mock.timers.tick(10_000);
    }
    await scheduler.stop();
    assert.match(lines[0] ?? '', /"task":"Fails"/);
});

test('a slow task does not overlap, and stopping waits for it and starts nothing more', async context => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const scheduler = new Scheduler(logger);
    const { promise, resolve } = Promise.withResolvers<void>();
    let runs = 0;
    scheduler.every(1, 'Slow', () => { runs++; return promise; });
    context.mock.timers.tick(60_000);
    await setImmediate();
    assert.equal(runs, 1);

    let isStopped = false;
    const stopping = scheduler.stop().then(() => { isStopped = true; });
    await setImmediate();
    assert.equal(isStopped, false);
    resolve();
    await stopping;
    context.mock.timers.tick(60_000);
    await setImmediate();
    assert.equal(runs, 1);
});
