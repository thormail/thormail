import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readDatabaseOptions, toSignalOptions } from '../src/database.ts';
import { EnvReader } from '../src/env.ts';

const REQUIRED = { DB_USER: 'user', DB_PASSWORD: 'password' };

test('the options come from the DB_* variables, and no connection waits forever', () => {
    const options = readDatabaseOptions(new EnvReader(REQUIRED));
    assert.deepEqual(options, {
        host: 'localhost', port: 5432, user: 'user', password: 'password', database: 'thormail_db', ssl: false, connectionTimeoutMillis: 10_000, statement_timeout: 60_000
    });
    assert.equal(toSignalOptions(options).query_timeout, 10_000);
    assert.deepEqual(readDatabaseOptions(new EnvReader({ ...REQUIRED, DB_SSL: 'true' })).ssl, { rejectUnauthorized: false });
});

test('the certificate of the database is verified when the user asks for it, with the public authorities or their own', async () => {
    const ssl = (env: Record<string, string>) => readDatabaseOptions(new EnvReader({ ...REQUIRED, ...env })).ssl;
    assert.deepEqual(ssl({ DB_SSL: 'true', DB_SSL_VERIFY: 'true' }), { rejectUnauthorized: true });
    const file = join(await mkdtemp(join(tmpdir(), 'ca-')), 'ca.pem');
    await writeFile(file, '-----BEGIN CERTIFICATE-----');
    assert.deepEqual(ssl({ DB_SSL_CA: file }), { rejectUnauthorized: true, ca: '-----BEGIN CERTIFICATE-----' });
    assert.throws(() => ssl({ DB_SSL_CA: join(tmpdir(), 'missing.pem') }), /ENOENT/);
});
