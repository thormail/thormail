import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findWeakSecrets, isWeakSecret } from '../src/secret-strength.ts';

test('short, repetitive or example secrets are weak, and the ones of setup.sh are not', () => {
    for (const weak of ['abc123', 'a'.repeat(64), 'change-me-change-me-change-me-change-me', 'my-thormail-secret-key-that-is-long-enough']) assert.ok(isWeakSecret(weak), weak);
    assert.equal(isWeakSecret('9f2c4e1b7a0d3f8e6c5b2a1d0e9f8c7b6a5d4e3f2c1b0a9f8e7d6c5b4a3f2e1d'), false);
    assert.deepEqual(findWeakSecrets({ JWT_SECRET: 'short', ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef' }), ['JWT_SECRET']);
});
