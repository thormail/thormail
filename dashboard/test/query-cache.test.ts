import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { QueryCache, type Topic } from '../src/data/query-cache.ts';

function createCache() {
    const tab = { isVisible: true };
    const cache = new QueryCache(() => tab.isVisible);
    /** Shows an answer that counts how many times it was asked. */
    const watch = (key: string, topics: Topic[], load?: () => Promise<unknown>) => {
        const calls = { count: 0 };
        const stop = cache.watch(key, { topics, onChange: () => {}, load: async () => { calls.count++; return load ? load() : calls.count; } });
        return { calls, stop };
    };
    return { tab, cache, watch };
}

test('an answer is asked again only when one of its topics changes', async () => {
    const { cache, watch } = createCache();
    const jobs = watch('jobs', ['queue']);
    const workers = watch('workers', ['workers']);
    await settle();
    cache.invalidate(['queue']);
    await settle();
    assert.deepEqual([jobs.calls.count, workers.calls.count], [2, 1]);
    assert.equal(cache.read('jobs').data, 2);
    cache.invalidate();
    await settle();
    assert.deepEqual([jobs.calls.count, workers.calls.count], [3, 2]);
});

test('a hidden tab asks for nothing, and asks once when it comes back', async () => {
    const { tab, cache, watch } = createCache();
    const { calls } = watch('jobs', ['queue']);
    await settle();
    tab.isVisible = false;
    for (let index = 0; index < 5; index++) cache.invalidate(['queue']);
    await settle();
    assert.equal(calls.count, 1);
    tab.isVisible = true;
    cache.resume();
    await settle();
    assert.equal(calls.count, 2);
});

test('what is not on the screen is not asked, and it is asked when it is shown again', async () => {
    const { cache, watch } = createCache();
    const first = watch('jobs', ['queue']);
    await settle();
    first.stop();
    cache.invalidate(['queue']);
    await settle();
    assert.equal(first.calls.count, 1);
    assert.equal(cache.read('jobs').data, 1, 'the previous answer is shown meanwhile');
    const second = watch('jobs', ['queue']);
    await settle();
    assert.equal(second.calls.count, 1);
});

test('many changes during a request are one more request', async () => {
    const { cache, watch } = createCache();
    let finish = () => {};
    const { calls } = watch('jobs', ['queue'], () => new Promise<void>(resolve => { finish = resolve; }));
    for (let index = 0; index < 5; index++) cache.invalidate(['queue']);
    finish();
    await settle();
    assert.equal(calls.count, 2);
    finish();
    await settle();
    assert.equal(calls.count, 2);
});

test('when an update fails, the previous answer stays with the error', async () => {
    const { cache, watch } = createCache();
    let isDown = false;
    watch('jobs', ['queue'], async () => { if (isDown) throw new Error('down'); return 'list'; });
    await settle();
    isDown = true;
    cache.invalidate(['queue']);
    await settle();
    const { data, error } = cache.read('jobs');
    assert.deepEqual([data, (error as Error).message], ['list', 'down']);
});
