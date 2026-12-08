import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCredentialsCipher } from '../src/credentials.ts';

test('only the same key and the original text can be decrypted', () => {
    const cipher = createCredentialsCipher('a'.repeat(64));
    const encrypted = cipher.encrypt('{"password":"ñ"}');
    assert.equal(cipher.decrypt(encrypted), '{"password":"ñ"}');
    assert.notEqual(cipher.encrypt('same'), cipher.encrypt('same'));

    const [version, iv, tag, data = ''] = encrypted.split(':');
    const changed = Buffer.from(data, 'base64');
    changed[0] = (changed[0] ?? 0) ^ 1;
    for (const wrong of [[version, iv, tag, changed.toString('base64')].join(':'), [version, iv, 'AAAA', data].join(':'), 'aabb:ccdd', '']) {
        assert.throws(() => cipher.decrypt(wrong));
    }
    assert.throws(() => createCredentialsCipher('b'.repeat(64)).decrypt(encrypted));
});
