import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createLogger } from '@thormail/shared/logger';
import { runMigrations } from '../../src/database/migrations.ts';
import { createDatabase, startProcess, until } from './helpers.ts';

const logger = createLogger({ service: 'test', level: 'error', write: () => {} });
let database: Awaited<ReturnType<typeof createDatabase>>;
before(async () => { database = await createDatabase(); });
after(() => database?.drop());

const login = (url: string, password: string) => fetch(`${url}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password })
}).then(response => response.status);

test('a new installation creates the tables and the first user, and the next start keeps everything', async () => {
    const first = await startProcess(database.name);
    const password = /Password: +(\S+)/.exec(first.output())?.[1] ?? '';
    assert.equal(await login(first.url, password), 200);
    assert.equal(await first.stop('SIGTERM'), 0);

    const state = async () => (await database.pool.query(
        'SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM workspaces) AS workspaces, (SELECT COUNT(*) FROM _migrations) AS migrations'
    )).rows[0];
    const before = await state();
    assert.equal(before.users, '1');

    const second = await startProcess(database.name, { STARTUP_PASSWORD: 'Another-one1!' });
    assert.equal(await login(second.url, password), 200);
    assert.doesNotMatch(second.output(), /Password:|Another-one1!/);
    await second.stop();
    assert.deepEqual(await state(), before);
});

test('an instance that is not the master answers requests and runs no scheduled tasks', async () => {
    await database.pool.query("INSERT INTO worker_nodes (id, hostname, pid, last_heartbeat) VALUES (gen_random_uuid(), 'gone', 1, NOW() - INTERVAL '1 hour')");
    const goneWorkers = async () => (await database.pool.query("SELECT 1 FROM worker_nodes WHERE hostname = 'gone'")).rowCount;
    const replica = await startProcess(database.name, { MASTER: 'false' });
    assert.match(replica.output(), /"isMaster":false/);
    assert.equal(await login(replica.url, 'wrong'), 401);
    // The master cleans when it starts, so a replica that is ready and did not clean never will.
    assert.equal(await goneWorkers(), 1);

    const master = await startProcess(database.name);
    assert.match(master.output(), /"isMaster":true/);
    await until(async () => await goneWorkers() === 0);
    assert.equal(await goneWorkers(), 0);
    await replica.stop();
    await master.stop();
});

test('the database password can have any character', async () => {
    const user = `${database.name}_user`;
    const password = 'p@ss/w:rd#%?&x';
    await database.asAdmin(`CREATE ROLE ${user} SUPERUSER LOGIN PASSWORD '${password}'`);
    const backend = await startProcess(database.name, { DB_USER: user, DB_PASSWORD: password });
    assert.equal(await backend.stop('SIGTERM'), 0);
    await database.asAdmin(`DROP ROLE ${user}`);
});

test('/health works without a session in both addresses, and only the allowed pages can use the API', async () => {
    const backend = await startProcess(database.name, { CORS_ORIGIN: 'https://a.example, https://b.example' });
    for (const path of ['/health', '/api/health']) {
        const response = await fetch(backend.url + path);
        assert.equal(response.status, 200);
        assert.deepEqual([response.headers.get('x-content-type-options'), response.headers.get('cache-control')], ['nosniff', 'no-store']);
        assert.equal((await response.json() as { status: string }).status, 'ok');
    }
    const preflight = (origin: string) => fetch(`${backend.url}/v1/send`, {
        method: 'OPTIONS', headers: { origin, 'access-control-request-headers': 'x-api-key' }
    });
    const allowed = await preflight('https://b.example');
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://b.example');
    assert.equal(allowed.headers.get('access-control-allow-headers'), 'x-api-key');
    assert.equal((await preflight('https://other.example')).headers.get('access-control-allow-origin'), null);
    await backend.stop();
});

test('migrations run once and in order when two instances start together, and a failed one leaves nothing', async () => {
    const own = await createDatabase();
    try {
        const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
        await writeFile(join(folder, '001_a.sql'), 'CREATE TABLE a (id int); SELECT pg_sleep(0.2);');
        await writeFile(join(folder, '002_b.sql'), 'ALTER TABLE a ADD COLUMN name text;');
        const run = () => runMigrations({ pool: own.pool, folder, logger });
        await Promise.all([run(), run(), run()]);

        await writeFile(join(folder, '003_c.sql'), 'CREATE TABLE c (id int); SELECT * FROM missing;');
        await assert.rejects(run, /003_c\.sql/);
        const { rows } = await own.pool.query("SELECT array_agg(filename ORDER BY id) AS files, to_regclass('c') AS c FROM _migrations");
        assert.deepEqual(rows, [{ files: ['001_a.sql', '002_b.sql'], c: null }]);

        await writeFile(join(folder, '003_c.sql'), 'CREATE TABLE c (id int);');
        await run(); // The lock of the failed attempt is free.
    } finally {
        await own.drop();
    }
});
