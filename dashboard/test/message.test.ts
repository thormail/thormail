import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillBody, stateOf } from '../src/messages/message.ts';

test('the content of a message is shown as it is sent', () => {
    assert.equal(fillBody({ body: 'Hi {{name}}', data: { name: 'Ana {{x}}' } }), 'Hi Ana {{x}}');
    assert.equal(fillBody({ body: 'Hi {{name}}' }), 'Hi {{name}}');
    assert.equal(fillBody({ data: 'x' }), '');
    const wrong = '{{#if a}}'.repeat(30);
    assert.equal(fillBody({ body: wrong, data: { a: 1 } }), wrong);
});

test('a message for later is not the same as one that waits for its turn', () => {
    const now = Date.parse('2026-12-07T10:00:00Z');
    const state = (status: string, attempts: number, scheduled_at: string) => stateOf({ status, attempts, scheduled_at }, now);
    assert.equal(state('pending', 0, '2027-01-15T10:00:00Z'), 'scheduled');
    assert.equal(state('pending', 2, '2026-12-07T10:05:00Z'), 'retrying');
    assert.equal(state('pending', 0, '2026-12-07T10:00:00Z'), 'pending');
    assert.equal(state('discarded', 0, '2027-01-15T10:00:00Z'), 'discarded');
    assert.equal(state('opened', 1, '2026-12-07T09:00:00Z'), 'success');
});
