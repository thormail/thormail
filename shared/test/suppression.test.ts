import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashRecipient, isSuppressible } from '../src/suppression.ts';

test('the hash is the same that the migration calculates, whatever the capital letters and spaces', () => {
    // The first 16 bytes of the SHA-256 of "abc", from the standard FIPS 180-4.
    assert.equal(hashRecipient(' ABC '), 'ba7816bf-8f01-cfea-4141-40de5dae2223');
    assert.notEqual(hashRecipient('abd'), hashRecipient('abc'));
});

test('the list applies to emails and SMS', () => {
    for (const [type, expected] of [[undefined, true], ['EMAIL', true], ['SMS', true], ['PUSH', false]] as const) assert.equal(isSuppressible(type), expected, type);
});
