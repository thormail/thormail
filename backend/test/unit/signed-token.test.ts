import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createSignedToken, readSignedToken } from '../../src/auth/signed-token.ts';

const secret = 'one';
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

test('a token made by another JWT library is valid, so nobody loses the session after the update', () => {
    // The example of RFC 7515, appendix A.1, with its key.
    const key = Buffer.from('AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow', 'base64url');
    const example = 'eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ';
    assert.equal(createHmac('sha256', key).update(example).digest('base64url'), 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');

    const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ userId: 'a', iat: 1, exp: 4e9 })}`;
    assert.equal(readSignedToken(`${content}.${createHmac('sha256', secret).update(content).digest('base64url')}`, secret)?.userId, 'a');
});

test('the content comes back until the token expires', context => {
    context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const token = createSignedToken({ userId: 'a' }, { secret, seconds: 60 });
    assert.deepEqual(readSignedToken(token, secret), { userId: 'a', iat: 1000, exp: 1060 });
    context.mock.timers.tick(60_000);
    assert.equal(readSignedToken(token, secret), undefined);
});

test('a token with other content, key, algorithm or form is rejected', () => {
    const token = createSignedToken({ role: 'member' }, { secret, seconds: 60 });
    const [header, claims, signature] = token.split('.') as [string, string, string];
    const signed = (content: string) => `${content}.${createHmac('sha256', secret).update(content).digest('base64url')}`;
    const forged = encode({ role: 'owner', exp: 4e9 });
    const wrong = [
        '', 'a', 'a.b', `${token}.x`, `${header}.${claims}.`, `${header}.${claims}`, `${header}.${forged}.${signature}`,
        `${encode({ alg: 'none' })}.${forged}.`, signed(`${encode({ alg: 'none' })}.${forged}`), signed(`${encode({ alg: 'HS512' })}.${forged}`),
        signed(`${header}.${encode({ role: 'owner' })}`), signed(`${header}.${encode('text')}`)
    ];
    for (const value of wrong) assert.equal(readSignedToken(value, secret), undefined, value);
    assert.equal(readSignedToken(token, 'two'), undefined);
});
