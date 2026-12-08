import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseTicks } from '../src/ui/ticks.ts';

test('the marks of an axis are few, whole and round, and every value fits', () => {
    assert.deepEqual(chooseTicks(0), [0, 1]);
    assert.deepEqual(chooseTicks(3), [0, 1, 2, 3]);
    assert.deepEqual(chooseTicks(1_130), [0, 200, 400, 600, 800, 1_000, 1_200]);
    for (const max of [1, 6, 7, 59, 60, 61, 999, 12_345, 98_765_432]) {
        const ticks = chooseTicks(max);
        assert.ok(ticks.length <= 7 && ticks.every(Number.isInteger) && ticks.at(-1)! >= max && ticks.at(-2)! < max, `${max}: ${ticks}`);
    }
});
