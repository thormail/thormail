import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKEND, chooseDrawn, DASHBOARD, MAX_DRAWN, placeWorkers, speedOf } from '../src/screens/home/network.ts';
import { findProblems, successRate, latestReport, messagesPerMinute, stateOf, type WorkerNode } from '../src/workers/worker.ts';

const worker = (change: Partial<WorkerNode> = {}, metrics = { rpm: 0, success_rate: 100 }): WorkerNode => ({
    id: 'a', hostname: 'host', pid: 1, current_load: 0, last_heartbeat: '2026-12-07T10:00:00.000Z', metadata: { metrics }, ...change
});
const NOW = Date.parse('2026-12-07T10:00:00.000Z');

test('the state of a worker comes from its last report', () => {
    assert.equal(stateOf(worker(), NOW), 'idle');
    assert.equal(stateOf(worker({ current_load: 2 }), NOW), 'sending');
    assert.equal(stateOf(worker({}, { rpm: 30, success_rate: 95 }), NOW), 'sending');
    assert.equal(stateOf(worker({}, { rpm: 30, success_rate: 60 }), NOW), 'failing');
    assert.equal(stateOf(worker({ current_load: 2 }), NOW + 15_000), 'late');
    assert.equal(stateOf(worker({ metadata: {} }), NOW), 'idle');
});

test('a worker is late compared with the other workers, not with the clock of the browser', () => {
    const silent = worker();
    const active = worker({ id: 'b', last_heartbeat: '2026-12-07T10:00:20.000Z' });
    const latest = latestReport([silent, active]);
    assert.deepEqual([silent, active].map(item => stateOf(item, latest)), ['late', 'idle']);
    assert.equal(latestReport([]), 0);
});

test('the speed of the drawing follows the messages per minute', () => {
    assert.deepEqual([1, 59, 60, 599, 600].map(speedOf), ['slow', 'slow', 'medium', 'medium', 'fast']);
    assert.equal(messagesPerMinute([worker({}, { rpm: 5, success_rate: 100 }), worker({ metadata: {} })]), 5);
});

for (const count of [1, 2, 10, MAX_DRAWN]) {
    test(`${count} workers do not touch each other, the backend or the edge`, () => {
        const places = placeWorkers(count);
        const radius = count > 12 ? 11 : 17;
        const others = [...places, BACKEND, DASHBOARD];
        for (const [index, { x, y }] of places.entries()) {
            assert.ok(x > radius && x < 400 - radius && y > radius && y < 320 - radius, `outside: ${x},${y}`);
            others.forEach((other, otherIndex) => {
                if (otherIndex !== index) assert.ok(Math.hypot(x - other.x, y - other.y) > radius * 2, `${index} touches ${otherIndex}`);
            });
        }
    });
}

test('with many workers the drawing keeps the ones with problems', () => {
    const many = Array.from({ length: 200 }, (_, index) => worker({ id: String(index).padStart(3, '0') }, { rpm: 10, success_rate: index === 199 ? 10 : 100 }));
    const drawn = chooseDrawn(many.toReversed(), NOW).map(({ id }) => id);
    assert.equal(drawn.length, MAX_DRAWN);
    assert.deepEqual([drawn[0], drawn.at(-1)], ['000', '199']);
});

test('the problems of a worker come from its own numbers, and the ones of a silent worker are old', () => {
    const tired = { metrics: { rpm: 30, success_rate: 60, avg_lag_ms: 90_000 }, cpu: { percentage: 97 }, ram: { used: 1, total: 100, free: 2 }, adapter_stats: { paused_adapters: 1 } };
    assert.deepEqual(findProblems(worker({ metadata: tired }), NOW), ['failing', 'slow', 'cpu', 'memory', 'paused']);
    assert.deepEqual(findProblems(worker({ metadata: tired }), NOW + 15_000), ['late']);
    assert.deepEqual(findProblems(worker(), NOW), []);
    assert.deepEqual(findProblems(worker({ metadata: { ram: { used: 1 } } }), NOW), []);
});

test('the success rate is never 100 % when something failed', () => {
    assert.deepEqual([successRate(1_000_000, 1), successRate(3, 1), successRate(5, 0)], [99.9, 75, 100]);
});
