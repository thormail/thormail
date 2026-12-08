import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { Batcher, BusyError } from '../../src/lib/batcher.ts';

test('calls that arrive together share groups, within the limits, and each one gets its result', async () => {
    const groups: number[][] = [];
    const batcher = new Batcher<number, number>({
        weigh: item => item, maxWeight: 10, maxItems: 3,
        run: async items => {
            groups.push(items);
            await nextTurn();
            return items.map(item => item === 4 ? { status: 'rejected', reason: new Error('four') } : { status: 'fulfilled', value: item * 2 });
        }
    });
    const results = await Promise.allSettled([1, 2, 3, 4, 50, 1].map(item => batcher.add(item)));
    assert.deepEqual(groups, [[1, 2, 3], [4], [50], [1]]);
    assert.deepEqual(results.map(result => result.status === 'fulfilled' ? result.value : result.reason.message), [2, 4, 6, 'four', 100, 2]);
});

test('when the operation fails, every call of the group fails and the next ones work', async () => {
    let fail = true;
    const batcher = new Batcher<number, number>({
        run: async items => {
            if (fail) throw new Error('down');
            return items.map(value => ({ status: 'fulfilled', value }));
        }
    });
    await assert.rejects(Promise.all([batcher.add(1), batcher.add(2)]), /down/);
    fail = false;
    assert.equal(await batcher.add(3), 3);
});

test('when too much is waiting, new calls are rejected and the accepted ones finish', async () => {
    const batcher = new Batcher<number, number>({
        weigh: item => item, maxWaiting: 3, maxWaitingWeight: 10,
        run: async items => items.map(value => ({ status: 'fulfilled', value }))
    });
    const results = await Promise.allSettled([4, 5, 6, 1, 0].map(item => batcher.add(item)));
    assert.deepEqual(results.map(result => result.status === 'fulfilled' ? result.value : result.reason instanceof BusyError), [4, 5, true, 1, true]);
    assert.equal(await batcher.add(50), 50); // One heavy call is accepted when nothing waits.
});

test('a call that waits too long is never started', async t => {
    t.mock.timers.enable({ apis: ['Date'] });
    const started: number[] = [];
    const batcher = new Batcher<number, number>({
        concurrency: 1, maxItems: 1, maxWaitMs: 20,
        run: async items => {
            started.push(...items);
            t.mock.timers.tick(60); // The first call is slow, so the second one waits too long.
            return items.map(value => ({ status: 'fulfilled', value }));
        }
    });
    const results = await Promise.allSettled([batcher.add(1), batcher.add(2)]);
    assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
    assert.deepEqual(started, [1]);
});
