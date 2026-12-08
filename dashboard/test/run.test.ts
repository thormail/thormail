import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MessageEvent } from '../src/messages/message.ts';
import { measureRun } from '../src/messages/run.ts';

const START = Date.parse('2026-12-07T12:00:00Z');
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();
const event = (status: string, seconds: number, change: Partial<MessageEvent> = {}): MessageEvent =>
    ({ id: `${status}${seconds}`, status, provider_identifier: null, to: null, subject: null, error: null, created_at: at(seconds), duration_ms: null, metadata: null, ...change });
const message = (status: string, scheduledSeconds = 0) => ({ status, created_at: at(0), scheduled_at: at(scheduledSeconds) });

test('the time of a sent message has all its attempts, and what happens later does not count', () => {
    const run = measureRun(message('opened'), [
        event('queued', 0), event('received', 1), event('attempt', 2), event('rescheduled', 2),
        event('received', 60), event('attempt', 61), event('success', 61), event('opened', 900)
    ]);
    assert.deepEqual(run, { startedAt: START, finishedAt: START + 61_000, status: 'opened' });
});

test('a message on its way has no end, also before its first step', () => {
    assert.equal(measureRun(message('processing'), [event('queued', 0), event('received', 1)])?.finishedAt, undefined);
    assert.equal(measureRun(message('pending'), [])?.startedAt, START);
});

test('the result is known before the list of messages changes', () => {
    assert.equal(measureRun(message('processing'), [event('queued', 0), event('success', 1)])?.status, 'completed');
    assert.equal(measureRun(message('pending'), [event('queued', 0), event('failed_final', 1)])?.status, 'failed');
});

test('sending it again starts from zero', () => {
    const run = measureRun(message('pending'), [event('queued', 0), event('attempt', 1), event('failed_final', 1), event('queued', 3600)]);
    assert.deepEqual(run, { startedAt: START + 3_600_000, finishedAt: undefined, status: 'pending' });
});

test('the time that the user asked to wait is not a delay', () => {
    const steps = [event('scheduled', 0)];
    assert.equal(measureRun(message('pending', 7200), steps)?.startedAt, START + 7_200_000);
    assert.equal(measureRun(message('completed', 7200), [...steps, event('received', 7203, { metadata: { lag_ms: 3000 } }), event('success', 7204)])?.startedAt, START + 7_200_000);
});

test('a message that was never sent has no time', () => {
    assert.equal(measureRun(message('discarded'), [event('queued', 0), event('discarded', 5)]), undefined);
    assert.equal(measureRun(message('completed'), []), undefined);
});
