import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readAlertSettings, type TriggerName } from '@thormail/shared/alert-settings';
import { createCredentialsCipher } from '@thormail/shared/credentials';
import { createLogger } from '@thormail/shared/logger';
import { AdapterHealth } from '../../src/adapters/adapter-health.ts';
import { Alerts } from '../../src/alerts/alerts.ts';
import { Monitor } from '../../src/alerts/monitor.ts';
import { runMigrations } from '../../src/database/migrations.ts';
import { Cleaner } from '../../src/maintenance/cleaner.ts';
import { SettingsStore } from '../../src/settings/settings-store.ts';
import { WorkerList } from '../../src/workers/worker-list.ts';
import { createDatabase } from './helpers.ts';

const logger = createLogger({ service: 'test', level: 'error' });
const MINUTE_MS = 60_000;

let database: Awaited<ReturnType<typeof createDatabase>>;
let receiver: Server;
let received: string[];
let workspaceId: string;

const query = async (sql: string, values?: unknown[]) => (await database.pool.query(sql, values)).rows;

before(async () => {
    database = await createDatabase();
    await runMigrations({ pool: database.pool, logger, folder: fileURLToPath(new URL('../../database/migrations', import.meta.url)) });
    receiver = createServer(async (request, response) => {
        let body = '';
        for await (const chunk of request) body += chunk;
        received.push(JSON.parse(body).message);
        response.end();
    });
    await new Promise<void>(resolve => { receiver.listen(0, resolve); });
});
after(async () => {
    receiver?.close();
    await database?.drop();
});
beforeEach(async () => {
    received = [];
    await query('TRUNCATE email_queue, worker_logs, provider_health_metrics, thormail_analytics_realtime, worker_nodes');
    await query('DELETE FROM email_providers_config');
    workspaceId = (await query("INSERT INTO workspaces (name, api_key) VALUES ('My shop', $1) RETURNING id", [randomUUID()]))[0].id;
});

const addAdapter = (identifier: string, { health = 100, isActive = true } = {}) => query(`
    INSERT INTO email_providers_config (workspace_id, identifier, credentials_enc, is_active, health_score) VALUES ($1, $2, 'x', $3, $4)
`, [workspaceId, identifier, isActive, health]);
const healthOf = async (identifier: string) => (await query('SELECT health_score FROM email_providers_config WHERE identifier = $1', [identifier]))[0].health_score;
const addJobs = (count: number, status: string, { adapter = 'one', minutesAgo = 0 } = {}) => query(`
    INSERT INTO email_queue (workspace_id, payload, status, provider_identifier, scheduled_at, locked_at)
    SELECT $1, '{}', $2, $3, NOW() - make_interval(mins => $4), NOW() - make_interval(mins => $4) FROM generate_series(1, $5)
`, [workspaceId, status, adapter, minutesAgo, count]);

/** Runs the checks of one trigger at each moment, and returns the alerts that arrived. */
async function check(trigger: TriggerName, options: object, minutes = [0]): Promise<string[]> {
    received = [];
    const settings = new SettingsStore(database.pool);
    const alerts = new Alerts({ settings, cipher: createCredentialsCipher('key'), logger });
    await alerts.changeSettings(readAlertSettings({
        channels: { webhook: { enabled: true, url: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}` } },
        triggers: { [trigger]: { enabled: true, channels: ['webhook'], ...options } }
    }));
    const monitor = new Monitor({ pool: database.pool, workers: new WorkerList(database.pool), alerts });
    for (const minute of minutes) await monitor.run(minute * MINUTE_MS);
    return received;
}

test('the stuck jobs return to the queue, and the ones in process do not', async () => {
    await addJobs(2, 'processing', { minutesAgo: 6 });
    await addJobs(1, 'processing', { minutesAgo: 4 });
    const cleaner = new Cleaner(database.pool);
    assert.equal(await cleaner.recoverJobs(), 2);
    assert.equal(await cleaner.recoverJobs(), 0);
    assert.deepEqual(await query('SELECT status, COUNT(*)::int AS count FROM email_queue GROUP BY 1 ORDER BY 1'),
        [{ status: 'pending', count: 2 }, { status: 'processing', count: 1 }]);
});

test('the monthly quota starts again on its day, once, also after some days without the backend', async () => {
    const { day } = (await query('SELECT EXTRACT(DAY FROM CURRENT_DATE)::int AS day'))[0];
    const usage = async (startedOn: string, resetDay: number) => {
        await addAdapter('quota');
        await query(`UPDATE email_providers_config SET quota_usage = 50, quota_reset_day = $1, quota_started_on = ${startedOn} WHERE identifier = 'quota'`, [resetDay]);
        await new Cleaner(database.pool).resetQuotas();
        const [row] = await query("DELETE FROM email_providers_config WHERE identifier = 'quota' RETURNING quota_usage");
        return row.quota_usage;
    };
    assert.equal(await usage('CURRENT_DATE', day), 50, 'it started today');
    assert.equal(await usage('CURRENT_DATE - 1', day), 0, 'its day is today');
    assert.equal(await usage('CURRENT_DATE - 40', 31), 0, 'more than a month, with any day');
    assert.equal(await usage('CURRENT_DATE - 1', day === 1 ? 15 : day - 1), 50, 'it started yesterday, on its day');
});

test('a message that waited more than 3 days ends as failed, with the reason in its history', async () => {
    const [old, recent] = await Promise.all(['4 days', '2 days'].map(async age => (await query(`
        INSERT INTO email_queue (workspace_id, payload, status, scheduled_at) VALUES ($1, '{"to":"a@example.com"}', 'pending', NOW() - $2::interval) RETURNING id
    `, [workspaceId, age]))[0].id));
    const cleaner = new Cleaner(database.pool);
    assert.equal(await cleaner.expirePending(), 1);
    assert.equal(await cleaner.expirePending(), 0);
    const statusOf = async (id: string) => (await query('SELECT status FROM email_queue WHERE id = $1', [id]))[0].status;
    assert.deepEqual([await statusOf(old), await statusOf(recent)], ['failed', 'pending']);
    assert.match((await query('SELECT error FROM worker_logs WHERE queue_id = $1', [old]))[0].error, /too old/);
});

test('the health follows the attempts, and one minute counts once', async () => {
    await addAdapter('bad');
    await addAdapter('good', { health: 50 });
    await addAdapter('idle', { health: 50 });
    const addAttempt = (adapter: string, isSuccess: boolean) => query(`
        INSERT INTO worker_logs (workspace_id, queue_id, status, provider_identifier, duration_ms, metadata, created_at)
        VALUES ($1, 1, 'attempt', $2, 100, jsonb_build_object('is_success', $3::boolean), date_trunc('minute', NOW() - INTERVAL '70 seconds') + INTERVAL '5 seconds')
    `, [workspaceId, adapter, isSuccess]);
    for (const isSuccess of [true, false, false, false]) await addAttempt('bad', isSuccess);
    await addAttempt('good', true);

    const health = new AdapterHealth(database.pool);
    await Promise.all([health.update(), health.update()]);
    await health.update();
    assert.equal(await healthOf('bad'), 70, '4 attempts move it 40% of the way to 25');
    assert.equal(await healthOf('good'), 53, 'one attempt moves it little');

    await health.recoverIdle();
    assert.deepEqual([await healthOf('idle'), await healthOf('good')], [55, 53]);
});

test('a bounce is about the address, so it does not lower the health of the adapter', async () => {
    await addAdapter('sender');
    await query(`
        INSERT INTO worker_logs (workspace_id, queue_id, status, provider_identifier, metadata, created_at)
        SELECT $1, 1, 'webhook_hard_reject', 'sender', '{"is_success": false}', date_trunc('minute', NOW() - INTERVAL '70 seconds') + INTERVAL '5 seconds'
        FROM generate_series(1, 20)
    `, [workspaceId]);
    await new AdapterHealth(database.pool).update();
    assert.equal(await healthOf('sender'), 100);
});

test('the health of a connection is reset by hand, and the workers are told', async () => {
    await addAdapter('tired', { health: 12 });
    const listener = await database.pool.connect();
    await listener.query('LISTEN config_update_signal');
    const signal = new Promise<string | undefined>(resolve => { listener.once('notification', message => resolve(message.payload)); });
    const health = new AdapterHealth(database.pool);
    assert.equal(await health.reset(workspaceId, 'tired'), true);
    assert.equal(await healthOf('tired'), 100);
    assert.equal(JSON.parse(await signal ?? '{}').settings_changed, true, 'the workers end its pause');
    listener.release();
    assert.equal(await health.reset(workspaceId, 'missing'), false);
});

test('long situations send an alert only after their time', async () => {
    assert.equal((await check('no_workers', { threshold_minutes: 5 }, [0, 4])).length, 0);
    assert.equal((await check('no_workers', { threshold_minutes: 5 }, [0, 5, 6])).length, 1);
    assert.equal((await check('empty_queue', { threshold_minutes: 5 }, [0, 5])).length, 1);
    await query("INSERT INTO worker_nodes (id, hostname, pid, status, last_heartbeat) VALUES (gen_random_uuid(), 'one', 1, 'active', NOW())");
    await addJobs(1, 'pending');
    assert.equal((await check('no_workers', { threshold_minutes: 5 }, [0, 5])).length, 0);
    assert.equal((await check('empty_queue', { threshold_minutes: 5 }, [0, 5])).length, 0);
});

test('an adapter with problems is named in the alert', async () => {
    await addAdapter('smtp:one', { health: 0 });
    await addJobs(9, 'failed', { adapter: 'smtp:one' });
    await addJobs(1, 'delivered', { adapter: 'smtp:one' });
    await addJobs(10, 'completed', { adapter: 'smtp:two' });
    await query(`
        INSERT INTO provider_health_metrics (time_bucket, provider_identifier, workspace_id, total_attempts, success_count, failure_count, avg_duration_ms)
        VALUES (NOW(), 'smtp:one', $1, 10, 10, 0, 9000)
    `, [workspaceId]);
    const triggers: [TriggerName, object, RegExp][] = [
        ['reputation_drop', { threshold_percentage: 50.5 }, /Health: 0%/],
        ['high_failure_rate', { threshold_percentage: 12.5, minimum_emails: 10 }, /9 of 10 \(90\.0%\)/],
        ['high_latency', { threshold_ms: 5000 }, /Average time: 9,000 ms\nLimit: 5,000 ms/]
    ];
    for (const [trigger, options, expected] of triggers) {
        const [alert, ...others] = await check(trigger, options);
        assert.match(alert ?? '', expected, trigger);
        assert.match(alert ?? '', /Adapter: smtp:one\nWorkspace: My shop/, trigger);
        assert.equal(others.length, 0, trigger);
    }
});

test('the state of the queue sends its alerts', async () => {
    assert.equal((await check('no_active_adapters', {})).length, 1);
    await addAdapter('one');
    assert.equal((await check('no_active_adapters', {})).length, 0);

    await addJobs(5, 'processing', { minutesAgo: 20 });
    assert.equal((await check('stuck_jobs', { threshold_minutes: 15, minimum_count: 5 })).length, 1);
    assert.equal((await check('stuck_jobs', { threshold_minutes: 15, minimum_count: 6 })).length, 0);

    await addJobs(3, 'pending', { minutesAgo: 20 });
    assert.equal((await check('no_sends_with_queue', { threshold_minutes: 15 })).length, 1);
    await query(`
        INSERT INTO worker_logs (workspace_id, queue_id, status) SELECT $1, 1, status FROM unnest(ARRAY['success', 'queued', 'queued']) AS status
    `, [workspaceId]);
    assert.equal((await check('no_sends_with_queue', { threshold_minutes: 15 })).length, 0);
    assert.equal((await check('email_spike', { minimum_threshold: 2, spike_multiplier: 2 })).length, 1);
    assert.equal((await check('email_spike', { minimum_threshold: 3, spike_multiplier: 2 })).length, 0);
});
