import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TtlCache } from '../../src/lib/ttl-cache.ts';

test('simultaneous calls share one load, and the oldest value leaves when the cache is full', async () => {
    const loads: string[] = [];
    const cache = new TtlCache<string>({ maxEntries: 2, load: async key => { loads.push(key); return key; } });
    await Promise.all([cache.get('a'), cache.get('a')]);
    await cache.get('b');
    await cache.get('c');
    await cache.get('b');
    assert.deepEqual(loads, ['a', 'b', 'c']);
    await cache.get('a');
    assert.deepEqual(loads, ['a', 'b', 'c', 'a']);
});

test('the values of a group are deleted together', async () => {
    const loads: string[] = [];
    const cache = new TtlCache<string>({ load: async key => { loads.push(key); return key; } });
    const keys = ['a:1', 'a:30', 'b:1'];
    for (const key of keys) await cache.get(key);
    cache.deleteGroup('a:');
    for (const key of keys) await cache.get(key);
    assert.deepEqual(loads, [...keys, 'a:1', 'a:30']);
});

test('missing values, errors, deleted values and old values are loaded again', async t => {
    t.mock.timers.enable({ apis: ['Date'] });
    const answers: (() => string | undefined)[] = [() => undefined, () => { throw new Error('down'); }, () => 'one', () => 'two', () => 'three'];
    const cache = new TtlCache<string>({ ttlMs: 30, load: async () => answers.shift()?.() });
    assert.equal(await cache.get('a'), undefined);
    await assert.rejects(cache.get('a'), /down/);
    assert.equal(await cache.get('a'), 'one');
    cache.delete('a');
    assert.equal(await cache.get('a'), 'two');
    t.mock.timers.tick(40);
    assert.equal(await cache.get('a'), 'three');
});
