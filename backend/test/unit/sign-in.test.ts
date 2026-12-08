import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRecoveryCodes, hashCode, normalizeCode } from '../../src/sign-in/recovery-codes.ts';
import { codeAt, createTotpSecret, findStep, fromBase32, stepAt, toBase32, totpUri } from '../../src/sign-in/totp.ts';

// The secret of the test vectors of RFC 6238 for SHA-1.
const RFC_SECRET = toBase32(Buffer.from('12345678901234567890'));

test('the codes are the ones of RFC 6238', () => {
    for (const [seconds, code] of [[59, '94287082'], [1111111109, '07081804'], [1234567890, '89005924'], [20000000000, '65353130']] as const) {
        assert.equal(codeAt(RFC_SECRET, stepAt(seconds * 1000), 8), code, String(seconds));
    }
    assert.deepEqual(fromBase32(toBase32(Buffer.from('any bytes'))), Buffer.from('any bytes'));
});

test('a code works one step before and after, and not further', () => {
    const secret = createTotpSecret();
    const now = Date.UTC(2026, 11, 7, 12);
    const step = stepAt(now);
    assert.equal(findStep(secret, codeAt(secret, step), now), step);
    assert.equal(findStep(secret, codeAt(secret, step - 1), now), step - 1);
    assert.equal(findStep(secret, codeAt(secret, step + 2), now), undefined);
    assert.equal(findStep(secret, 'abcdef', now), undefined);
    assert.match(totpUri(secret, 'ana@example.com'), /^otpauth:\/\/totp\/ThorMail%3Aana%40example\.com\?secret=[A-Z2-7]+&issuer=ThorMail/);
});

test('recovery codes are different, and the same whatever the case or dashes', () => {
    const codes = createRecoveryCodes();
    assert.equal(new Set(codes).size, 10);
    for (const code of codes) assert.match(code, /^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    assert.equal(normalizeCode(' abcde fghij '), 'ABCDEFGHIJ');
    assert.deepEqual(hashCode(codes[0]!.toLowerCase().replace('-', ' ')), hashCode(codes[0]!));
});
