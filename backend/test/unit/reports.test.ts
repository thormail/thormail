import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DailyCount } from '../../src/statistics/daily-counts.ts';
import type { Request } from 'express';
import { readRange } from '../../src/http/range.ts';
import { byAdapter, ofCapacity, ofHealth, ofQueue, ofToday, ofWorkload } from '../../src/statistics/reports.ts';

const count = (daysAgo: number, status: string, value: number, adapter = 'one'): DailyCount =>
    ({ date: `2026-12-${String(20 - daysAgo).padStart(2, '0')}`, daysAgo, adapter, status, count: value });
const counts = [
    count(14, 'completed', 70), count(7, 'failed', 7), count(1, 'delivered', 20), count(1, 'bounced', 14, 'two'),
    count(0, 'completed', 6), count(0, 'opened', 2), count(0, 'failed', 1), count(0, 'rejected', 1, 'two'),
    count(0, 'pending', 5, 'unassigned'), count(0, 'discarded', 5, 'unassigned')
];

test('today groups the statuses that mean the same', () => {
    assert.deepEqual(ofToday(counts), { total_sent: 10, total_success: 8, success_rate: 80 });
    const blocked = [...counts, count(0, 'suppressed', 90, 'unassigned')];
    assert.deepEqual([ofToday(blocked).total_sent, ofToday(blocked).success_rate, ofHealth(blocked).processed_today], [10, 80, 10], 'nobody tried to send them');
    assert.deepEqual(ofQueue(counts.filter(({ daysAgo }) => daysAgo === 0)),
        { pending: 5, processing: 0, completed: 8, failed: 1, discarded: 5, bounced: 1, suppressed: 0, total: 20, scheduled: 0,
          statuses: { completed: 6, opened: 2, failed: 1, rejected: 1, pending: 5, discarded: 5 } });
    const { pending, scheduled } = ofQueue([...counts, count(-3, 'pending', 4, 'unassigned')]);
    assert.deepEqual([pending, scheduled], [9, 4]);
});

test('adapters are sorted by volume, without the messages that nobody took', () => {
    assert.deepEqual(byAdapter(counts).map(adapter => [adapter.provider_identifier, adapter.total]), [['one', 106], ['two', 15]]);
});

test('each range includes the shorter ones', () => {
    assert.deepEqual(ofWorkload(counts), {
        today: { received: 20, processed: 15 }, week: { received: 54, processed: 49 },
        '15d': { received: 131, processed: 126 }, month: { received: 131, processed: 126 }
    });
});

test('today is compared with the average of the 7 days before', () => {
    const health = ofHealth(counts);
    assert.deepEqual([health.processed_today, health.avg_daily_failures, health.avg_daily_bounces], [10, 1, 2]);
});

test('the capacity is the busiest day, and every report works with and without messages', () => {
    const { history, ...capacity } = ofCapacity(counts);
    assert.deepEqual(capacity, { avg_daily: 33, max_capacity: 70, total_30d: 98, today_volume: 8 });
    assert.deepEqual(history.map(day => day.count), [70, 20, 8]);
    for (const value of [ofCapacity, ofHealth, ofToday].flatMap(report => Object.values(report([])))) {
        assert.ok(Array.isArray(value) || Number.isFinite(value));
    }
});

test('a range of 7 days has 7 days, and the last 24 hours began yesterday', () => {
    const daysBefore = (range: string) => readRange({ query: { range } } as unknown as Request, '24h').daysBefore;
    assert.deepEqual(['today', '12h', '24h', '2d', '3d', '7d', '30d', '90d', 'x'].map(daysBefore), [0, 0, 1, 1, 2, 6, 29, 89, 1]);
});
