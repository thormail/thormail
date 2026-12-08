import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureGrowth } from '../src/screens/suppression/growth.ts';

const days = (weekBefore: number, lastWeek: number) => [...Array(16).fill(1), ...Array(7).fill(weekBefore), ...Array(7).fill(lastWeek)];

test('the numbers of the block list say if more recipients enter it than before', () => {
    assert.deepEqual(measureGrowth(days(1, 3)), { today: 3, lastWeek: 21, weekBefore: 7, lastMonth: 44, trend: 'up' });
    assert.equal(measureGrowth(days(3, 1)).trend, 'down');
    assert.equal(measureGrowth(days(2, 2)).trend, 'steady');
    assert.equal(measureGrowth([...Array(26).fill(0), 1, 0, 0, 1]).trend, 'steady', 'two more is chance');
    assert.equal(measureGrowth(Array(30).fill(0)).trend, 'none');
    assert.deepEqual(measureGrowth([]), { today: 0, lastWeek: 0, weekBefore: 0, lastMonth: 0, trend: 'none' });
});
