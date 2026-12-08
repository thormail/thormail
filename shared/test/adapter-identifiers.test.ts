import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adapterIdentifiers } from '../src/adapters/registry.ts';

test('an installed adapter can be configured five times in a workspace', () => {
    assert.deepEqual(adapterIdentifiers('thormail:smtp'), ['thormail:smtp', 'thormail:smtp_2', 'thormail:smtp_3', 'thormail:smtp_4', 'thormail:smtp_5']);
});
