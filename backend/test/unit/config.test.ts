import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../../src/config/config.ts';

const REQUIRED = { DB_USER: 'user', DB_PASSWORD: 'password', ENCRYPTION_KEY: 'a'.repeat(64), JWT_SECRET: 'secret' };

test('every required variable that is missing is named', () => {
    assert.throws(() => readConfig({ JWT_SECRET: '' }), /DB_USER[^]*DB_PASSWORD[^]*ENCRYPTION_KEY[^]*JWT_SECRET/);
});

test('the other variables have the documented defaults', () => {
    const { db, port, corsOrigin, trustProxyHops, maxPayloadMb, idempotencySeconds } = readConfig(REQUIRED);
    assert.deepEqual([db.host, db.port, db.database, db.ssl], ['localhost', 5432, 'thormail_db', false]);
    assert.deepEqual({ port, corsOrigin, trustProxyHops, maxPayloadMb, idempotencySeconds },
        { port: 4000, corsOrigin: '*', trustProxyHops: 1, maxPayloadMb: 2, idempotencySeconds: 86_400 });
});

for (const [value, expected] of [['', true], ['true', true], ['YES', true], ['1', true], ['false', false], ['0', false]] as const) {
    test(`MASTER="${value}" gives master=${expected}`, () => {
        assert.equal(readConfig({ ...REQUIRED, MASTER: value }).isMaster, expected);
    });
}

test('CORS_ORIGIN is one address or a list', () => {
    assert.deepEqual(readConfig({ ...REQUIRED, CORS_ORIGIN: 'https://a.example' }).corsOrigin, ['https://a.example']);
    assert.deepEqual(readConfig({ ...REQUIRED, CORS_ORIGIN: 'https://a.example, https://b.example' }).corsOrigin,
        ['https://a.example', 'https://b.example']);
});
