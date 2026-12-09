import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io } from 'socket.io-client';
import { startBackend, type Workspace } from './helpers.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let token: string;

before(async () => {
    backend = await startBackend();
    workspace = await backend.createWorkspace();
    token = await backend.createOwnerToken(workspace);
});
after(() => backend?.stop());

test('only the owner sees or changes the settings of the installation, whatever the role in a workspace', async () => {
    const [member, admin] = [await backend.createUser(workspace, 'member'), await backend.createUser(workspace, 'admin')];
    for (const path of ['/api/settings/global', '/api/retention', '/api/notifications/config']) {
        for (const other of [member, admin]) {
            assert.equal((await backend.request('GET', path, { token: other })).status, 403, path);
            assert.equal((await backend.request('PUT', path, { token: other, body: {} })).status, 403, path);
        }
        assert.equal((await backend.request('GET', path)).status, 401, path);
    }
});

test('only the settings of the request change, and a wrong one saves nothing', async () => {
    const put = (body: object) => backend.request('PUT', '/api/settings/global', { token, body });
    const read = async () => (await backend.request('GET', '/api/settings/global', { token })).json;
    assert.equal((await put({ max_login_attempts: '7', npm_registry: 'https://npm.test/', transactional_workspace_id: workspace.id })).status, 200);
    assert.equal((await put({ account_lockout_duration: 10, redis_host: 'old' })).status, 200);
    const expected = { max_login_attempts: 7, npm_registry: 'https://npm.test', transactional_workspace_id: workspace.id, account_lockout_duration: 10 };
    for (const [key, value] of Object.entries(expected)) assert.equal((await read())[key], value, key);
    assert.equal((await read()).redis_host, undefined);

    for (const wrong of [{ npm_registry: 'file:///etc' }, { max_login_attempts: 0 }, { transactional_workspace_id: '00000000-0000-7000-8000-000000000000' }, { transactional_workspace_id: 'x' }]) {
        assert.equal((await put({ account_lockout_duration: 99, ...wrong })).status, 400, JSON.stringify(wrong));
    }
    assert.equal((await read()).account_lockout_duration, 10);
});

test('the retention has a minimum', async () => {
    const put = async (retention: unknown) => (await backend.request('PUT', '/api/retention', { token, body: { retention } })).status;
    assert.equal((await backend.request('GET', '/api/retention', { token })).json.retention, 30);
    for (const wrong of [29, 'x', null, 1e9, 30.5]) assert.equal(await put(wrong), 400, String(wrong));
    assert.equal(await put('45'), 200);
    assert.equal((await backend.request('GET', '/api/retention', { token })).json.retention, 45);
});

test('the alerts are configured and tested', async () => {
    const request = (method: string, path: string, body?: object) => backend.request(method, `/api/notifications/${path}`, { token, ...(body && { body }) });
    const { json: settings } = await request('GET', 'config');
    settings.triggers.no_workers.enabled = true;
    assert.equal((await request('PUT', 'config', settings)).status, 200);
    assert.deepEqual((await request('GET', 'config')).json, settings);
    for (const wrong of [{}, { channels: 'x' }, { channels: {}, triggers: [] }]) assert.equal((await request('PUT', 'config', wrong)).status, 400);

    // Several people change different parts at the same time, and nobody undoes the work of another.
    const names = ['stuck_jobs', 'email_spike', 'high_latency', 'empty_queue'];
    await Promise.all([
        request('PUT', 'config', { channels: { slack: { enabled: true, webhook_url: 'https://slack.test/x' } } }),
        ...names.map(name => request('PUT', 'config', { triggers: { [name]: { ...settings.triggers[name], enabled: true } } }))
    ]);
    const { json: changed } = await request('GET', 'config');
    assert.deepEqual([changed.channels.slack.webhook_url !== '' && changed.channels.slack.enabled, ...['no_workers', ...names].map(name => changed.triggers[name].enabled)], [true, true, true, true, true, true]);
    const { rows: [saved] } = await backend.db.query("SELECT value::text FROM app_settings WHERE key = 'notifications_config'");
    assert.match(saved.value, /^"v2:/);
    assert.doesNotMatch(JSON.stringify(changed), /slack\.test/);

    assert.equal((await request('POST', 'test', { channel: 'webhook', config: { url: `${backend.url}/health` } })).status, 400);
    assert.equal((await request('POST', 'test', { channel: 'constructor', config: {} })).status, 400);
    const failed = await request('POST', 'test', { channel: 'slack', config: {} });
    assert.deepEqual([failed.status, failed.json.error, failed.json.reason], [400, 'alerts.not_sent', '"webhook_url" is not configured']);
});

test('a worker that connects is announced, also after the connection with the database is cut', async () => {
    const socket = io(backend.url, { auth: { token }, transports: ['websocket'] });
    let changes = 0;
    socket.on('changed', (topics: string[]) => { if (topics.includes('workers')) changes++; });
    const addWorker = (hostname: string) => backend.db.query(
        "INSERT INTO worker_nodes (id, hostname, pid, status, last_heartbeat) VALUES (gen_random_uuid(), $1, 1, 'active', NOW())", [hostname]
    );
    // The backend listens to several signals one by one, and a connection that was cut can still be in the list for a moment.
    const listener = async () => (await backend.db.query<{ pid: number }>(`
        SELECT pid FROM pg_stat_activity
        WHERE datname = current_database() AND query = 'LISTEN "worker_update_signal"' AND state = 'idle'
        ORDER BY backend_start DESC LIMIT 1
    `)).rows[0]?.pid;
    try {
        await new Promise<void>(resolve => { socket.once('connect', resolve); });
        await addWorker('server-1');
        await backend.until(() => changes === 1);

        const before = await backend.until(listener);
        await backend.db.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()");
        await backend.until(async () => await listener().then(pid => pid !== undefined && pid !== before));
        await addWorker('server-2');
        await backend.until(() => changes === 2);
        assert.equal((await backend.request('GET', '/health')).status, 200);
    } finally {
        socket.close();
    }
});
