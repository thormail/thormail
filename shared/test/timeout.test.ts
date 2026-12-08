import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TimeoutError, withTimeout } from '../src/timeout.ts';

test('a call that does not answer in time fails, and one that answers keeps its result', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const late = withTimeout(new Promise(() => undefined), 30_000, 'Send timeout (30s)');
    t.mock.timers.tick(30_000);
    await assert.rejects(late, (error: unknown) => error instanceof TimeoutError && error.message === 'Send timeout (30s)');
    assert.equal(await withTimeout(Promise.resolve('sent'), 30_000, 'x'), 'sent');
    await assert.rejects(withTimeout(Promise.reject(new Error('refused')), 30_000, 'x'), /refused/);
});
