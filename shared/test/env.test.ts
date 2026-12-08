import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EnvReader } from '../src/env.ts';

test('defaults apply to empty variables, and every problem is reported at once', () => {
    const env = new EnvReader({ EMPTY: '', NUMBER: '5', WRONG: '5x', YES: 'Yes' });
    assert.equal(env.string('EMPTY', 'default'), 'default');
    assert.equal(env.integer('NUMBER', 1), 5);
    assert.equal(env.boolean('YES', false), true);
    env.assertValid();
    env.string('MISSING');
    env.integer('WRONG', 1);
    assert.throws(() => env.assertValid(), /MISSING[^]*WRONG/);
});
