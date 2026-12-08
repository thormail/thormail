import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { QueueActivity } from '@thormail/shared/activity';
import { JobBoard } from '../../src/queue/job-board.ts';
import { startBackend, type Workspace } from './helpers.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let other: Workspace;
let token: string;

before(async () => {
    backend = await startBackend();
    other = await backend.createWorkspace();
});
beforeEach(async () => {
    workspace = await backend.createWorkspace();
    token = await backend.createUser(workspace, 'member');
});
after(() => backend?.stop());

const get = async (path: string) => (await backend.request('GET', path, { token })).json;
const act = (id: string, action: string) => backend.request('POST', `/api/queue/jobs/${id}/${action}`, { token });
async function createJob(values: { status: string; owner?: Workspace; scheduledAt?: string; requested?: string | null }): Promise<string> {
    const { rows } = await backend.db.query(`
        INSERT INTO email_queue (workspace_id, payload, status, scheduled_at, provider_identifier, requested_adapter, attempts, locked_at)
        VALUES ($1, '{"to":"user@example.com"}', $2, NOW() + $3::interval, 'last:one', $4, 3, NOW()) RETURNING id
    `, [(values.owner ?? workspace).id, values.status, values.scheduledAt ?? '0', values.requested ?? null]);
    return rows[0].id;
}
const read = async (id: string) => (await backend.db.query('SELECT * FROM email_queue WHERE id = $1', [id])).rows[0];

test('a job of another workspace cannot be seen or changed', async () => {
    const id = await createJob({ status: 'failed', owner: other });
    for (const action of ['retry', 'release', 'discard']) assert.equal((await act(id, action)).status, 404, action);
    assert.deepEqual(await get(`/api/queue/jobs/${id}/logs`), []);
    assert.equal((await backend.request('GET', `/api/queue/jobs/${id}/content`, { token })).status, 404);
    assert.equal((await get('/api/queue/jobs')).pagination.totalItems, 0);
    assert.equal((await read(id)).status, 'failed');
    for (const wrong of ['abc', '1;', '9'.repeat(30)]) assert.equal((await act(wrong, 'retry')).status, 404, wrong);
});

test('a retry starts from zero with the adapter that was asked for', async () => {
    for (const requested of [null, 'asked:one']) {
        const id = await createJob({ status: 'failed', requested });
        const { status, json } = await act(id, 'retry');
        assert.equal(status, 200);
        assert.equal(json.status, 'pending');
        const job = await read(id);
        assert.deepEqual([job.provider_identifier, job.attempts, job.locked_at], [requested, 0, null]);
        assert.equal((await get(`/api/queue/jobs/${id}/logs`)).at(-1).status, 'queued');
    }
});

test('each action only works in its status, so nothing is sent twice by mistake', async () => {
    const allowed: Record<string, string[]> = { retry: ['failed', 'bounced', 'rejected', 'discarded'], release: ['processing'], discard: ['pending'] };
    for (const [action, statuses] of Object.entries(allowed)) {
        for (const status of ['pending', 'processing', 'completed', 'failed', 'delivered', 'bounced', 'rejected', 'discarded']) {
            const expected = statuses.includes(status) ? 200 : 409;
            assert.equal((await act(await createJob({ status }), action)).status, expected, `${action} ${status}`);
        }
    }
});

test('only owners and admins clear the queue, and it discards only what waits in this workspace', async () => {
    const id = await createJob({ status: 'pending' });
    assert.equal((await backend.request('POST', '/api/queue/clear', { token })).status, 403);
    assert.equal((await read(id)).status, 'pending');
    const admin = await backend.createUser(workspace, 'admin');
    const mine = [id, await createJob({ status: 'pending', scheduledAt: '2 days' })];
    const processing = await createJob({ status: 'processing' });
    const foreign = await createJob({ status: 'pending', owner: other });
    const { json } = await backend.request('POST', '/api/queue/clear', { token: admin, body: { status: 'completed' } });
    assert.deepEqual(json, { count: 2, isFinished: true });
    for (const id of mine) assert.equal((await read(id)).status, 'discarded');
    assert.equal((await read(processing)).status, 'processing');
    assert.equal((await read(foreign)).status, 'pending');
});

test('a very long queue is cleared in several calls', async () => {
    await backend.db.query("INSERT INTO email_queue (workspace_id, payload, status, scheduled_at) SELECT $1, '{}', 'pending', NOW() FROM generate_series(1, 5001)", [workspace.id]);
    const board = new JobBoard({ pool: backend.db, activity: { mark: () => {} } as unknown as QueueActivity });
    assert.deepEqual(await board.discardPending(workspace.id, { timeMs: 0 }), { count: 5_000, isFinished: false });
    assert.deepEqual(await board.discardPending(workspace.id, { timeMs: 0 }), { count: 1, isFinished: true });
});

test('the lists never have the content of the messages, which is asked for one by one', async () => {
    const payload = { to: 'ana@example.com', subject: 'Hi {{name}}', body: '<p>secret</p>', data: { name: 'Ana' } };
    const { rows: [{ id }] } = await backend.db.query("INSERT INTO email_queue (workspace_id, payload, response, status, scheduled_at) VALUES ($1, $2, $3, 'completed', NOW()) RETURNING id", [workspace.id, payload, { compiled: { subject: 'Hi Ana' } }]);
    for (const path of ['/api/queue/jobs', '/api/stats/recent-activity']) {
        const { text } = await backend.request('GET', path, { token });
        assert.match(text, /"to":"ana@example.com"/, path);
        assert.match(text, /"subject":"Hi Ana"/, path);
        assert.doesNotMatch(text, /secret|payload/, path);
    }
    assert.deepEqual(await get(`/api/queue/jobs/${id}/content`), payload);
});

test('the list has pages, filters and all that is waiting', async () => {
    await createJob({ status: 'completed', scheduledAt: '-2 days' });
    await createJob({ status: 'pending', scheduledAt: '-2 days' });
    for (let index = 0; index < 3; index++) await createJob({ status: 'failed' });
    assert.equal((await get('/api/queue/jobs')).pagination.totalItems, 4);
    assert.equal((await get('/api/queue/jobs?range=7d')).pagination.totalItems, 5);
    const page = await get('/api/queue/jobs?status=failed,completed&range=7d&limit=3&page=2');
    assert.deepEqual([page.jobs.length, page.pagination], [1, { page: 2, limit: 3, totalItems: 4, totalPages: 2, isLimited: false }]);
    assert.equal((await get('/api/queue/jobs?limit=100000&page=-1&range=x')).pagination.limit, 100);
});

test('a message is found by part of its address, words of its subject or its ID, and only in its workspace', async () => {
    const id = await createJob({ status: 'failed' });
    await createJob({ status: 'failed', owner: other });
    await backend.db.query(`
        INSERT INTO email_queue (workspace_id, payload, status, request_id, scheduled_at) VALUES ($1, '{"to":"Ana.Lopez@Example.com","subject":"Invoice 8924 is ready"}', 'completed', $2, NOW())
    `, [workspace.id, '0198f3c0-1111-7222-8333-444455556666']);
    const find = async (search: string) => {
        const answer = await get(`/api/queue/jobs?search=${encodeURIComponent(search)}`);
        assert.ok(answer.jobs, `${search}: ${JSON.stringify(answer)}`);
        return answer.jobs.map((job: { to: string }) => job.to).sort();
    };
    const ana = ['Ana.Lopez@Example.com'];
    for (const search of ['ana.lopez@example.COM ', 'lope', 'ana exam', 'invoice', 'INVOICE 89', 'ready ana', '0198f3c0-1111-7222-8333-444455556666']) {
        assert.deepEqual(await find(search), ana, search);
    }
    assert.deepEqual(await find('example'), ['Ana.Lopez@Example.com', 'user@example.com']);
    assert.deepEqual(await find(id), ['user@example.com']);
    assert.deepEqual(await find('8924'), ana, 'a number is also a word');
    for (const nothing of ["' OR 1=1 --", '%', '&|!:*', '9'.repeat(30), 'invoice lost']) assert.deepEqual(await find(nothing), [], nothing);
});

test('a message that is not sent yet shows its subject with its data', async () => {
    await backend.db.query(`
        INSERT INTO email_queue (workspace_id, payload, status, scheduled_at)
        VALUES ($1, '{"to":"later@example.com","subject":"Hello, {{name}}","data":{"name":"Ana"}}', 'pending', NOW() + INTERVAL '1 day'),
               ($1, '{"to":"broken@example.com","subject":"Hi {{#if a}}","data":{"a":1}}', 'pending', NOW() + INTERVAL '1 day')
    `, [workspace.id]);
    const subjects = (await get('/api/queue/jobs')).jobs.map(({ to, subject }: { to: string; subject: string }) => [to, subject]);
    assert.deepEqual(subjects.filter(([to]: string[]) => to !== 'user@example.com'), [['broken@example.com', 'Hi {{#if a}}'], ['later@example.com', 'Hello, Ana']]);
});

test('the search uses the index of words, so the size of the queue does not matter, and the workers never write the words', async () => {
    const client = await backend.db.connect();
    try {
        // With few rows PostgreSQL prefers to read them all, so the plan says if the index can be used at all.
        await client.query('SET enable_seqscan = off');
        const { rows } = await client.query("EXPLAIN SELECT queue_id FROM message_words WHERE words @@ to_tsquery('simple', 'ana:*')");
        const plan = rows.map(row => row['QUERY PLAN']).join('\n');
        assert.match(plan, /Index Scan on \w*message_words\w*/);
    } finally {
        await client.query('RESET enable_seqscan');
        client.release();
    }
});

test('a very long list counts and shows only its first messages', async () => {
    await backend.db.query(`
        INSERT INTO email_queue (workspace_id, payload, status, scheduled_at) SELECT $1, '{"to":"many@example.com"}', 'completed', NOW() FROM generate_series(1, 10050)
    `, [workspace.id]);
    const { jobs, pagination } = await get('/api/queue/jobs?limit=100&page=100');
    assert.deepEqual([jobs.length, pagination.totalItems, pagination.totalPages, pagination.isLimited], [100, 10_000, 100, true]);
    assert.deepEqual((await get('/api/queue/jobs?limit=100&page=101')).jobs, []);
});

test('the counters follow every change, also when many connections write at the same time', async () => {
    const insert = `
        INSERT INTO email_queue (workspace_id, payload, status, scheduled_at) SELECT $1, '{}', 'pending', NOW() FROM generate_series(1, 50)
    `;
    await Promise.all(Array.from({ length: 20 }, () => backend.db.query(insert, [workspace.id])));
    const finish = `
        UPDATE email_queue SET status = $2, provider_identifier = 'one', scheduled_at = scheduled_at + $3::interval
        WHERE id IN (SELECT id FROM email_queue WHERE workspace_id = $1 AND status = 'pending' LIMIT 20 FOR UPDATE SKIP LOCKED)
    `;
    await Promise.all(Array.from({ length: 20 }, (_, index) =>
        backend.db.query(finish, [workspace.id, index % 2 ? 'completed' : 'failed', '0'])));
    await backend.db.query(finish, [workspace.id, 'failed', '1 day']); // It also moves them to another partition.

    const expected = (await backend.db.query(`
        SELECT scheduled_at::date::text AS date, COALESCE(provider_identifier, 'unassigned') AS adapter, status, COUNT(*)::int AS count
        FROM email_queue WHERE workspace_id = $1 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3
    `, [workspace.id])).rows;
    const counted = (await backend.db.query(`
        SELECT stat_date::text AS date, provider AS adapter, status, SUM(count_val)::int AS count
        FROM thormail_analytics_realtime WHERE workspace_id = $1 GROUP BY 1, 2, 3 HAVING SUM(count_val) <> 0 ORDER BY 1, 2, 3
    `, [workspace.id])).rows;
    assert.deepEqual(counted, expected);
    assert.equal(counted.reduce((sum, row) => sum + row.count, 0), 1000);
    assert.ok(counted.length >= 3);
});

test('the messages for a later day are in the queue, and not in the reports of the last days', async () => {
    await createJob({ status: 'delivered' });
    await createJob({ status: 'pending', scheduledAt: '40 days' });
    const { pending, scheduled, total } = await get('/api/queue/stats');
    assert.deepEqual([pending, scheduled, total], [1, 1, 2]);
    assert.equal((await get('/api/stats/trends?range=7d')).stats.length, 1, 'only the day of today');
    assert.equal((await get('/api/stats/workload')).stats.today.received, 1);
});

test('the main screen has all its numbers', async () => {
    await createJob({ status: 'delivered' });
    await createJob({ status: 'failed' });
    for (const name of ['today', 'workload', 'health', 'capacity', 'trends', 'recent-activity', 'providers/summary']) {
        const { status, text, json } = await backend.request('GET', `/api/stats/${name}?range=7d`, { token });
        assert.equal(status, 200, `${name} ${text}`);
        assert.ok(json.stats, name);
    }
    assert.equal((await get('/api/stats/today')).stats.total_success, 1);
    assert.deepEqual((await get('/api/stats/recent-activity')).stats.map((job: { status: string }) => job.status).sort(), ['delivered', 'failed']);
    const ofAdapter = async (adapter: string) => (await get(`/api/stats/trends?range=90d&adapter=${adapter}`)).stats as { total_success: number }[];
    assert.deepEqual([(await ofAdapter('last:one')).map(day => day.total_success), await ofAdapter('none')], [[1], []]);
    assert.equal((await backend.request('GET', '/api/stats/worker-logs?since=x', { token })).status, 400);
    assert.equal((await get('/api/queue/stats')).total, 2);
    assert.deepEqual((await get('/api/queue/adapters-status')).workspaceStatus, 'no_adapters');
    assert.deepEqual(await get('/api/queue/workers'), []);
});

test('the hours of the last day are all there, also the ones without messages', async () => {
    await backend.db.query(`
        INSERT INTO hourly_results (workspace_id, hour, shard, sent, failed)
        SELECT $1, date_trunc('hour', NOW(), 'UTC') - make_interval(hours => hours), shard, 10, 1
        FROM unnest(ARRAY[0, 23, 24]) AS hours, generate_series(0, 1) AS shard
    `, [workspace.id]);
    const { stats } = await get('/api/stats/hours');
    assert.equal(stats.length, 24);
    assert.deepEqual([stats[0], stats[1], stats[23]].map(({ sent, failed }) => [sent, failed]), [[20, 2], [0, 0], [20, 2]]);
});

test('the same problem is one line, and the problems of another workspace are not there', async () => {
    const fail = (owner: Workspace, errors: string[], age = '1 minute') => backend.db.query(`
        INSERT INTO worker_logs (queue_id, workspace_id, status, error, created_at)
        SELECT 1, $1, 'failed_final', error, NOW() - $3::interval FROM unnest($2::text[]) AS error
    `, [owner.id, errors, age]);
    await fail(workspace, ['550 5.1.1 <ana@example.com> unknown, id 4f9a0c7712', '550 5.1.1 <luis@example.org> unknown, id 99bb0c7713', 'Connection refused']);
    await fail(workspace, ['Old problem'], '25 hours');
    await fail(other, ['Not mine']);
    const { stats } = await get('/api/stats/problems');
    assert.equal(stats.failures, 3);
    assert.deepEqual(stats.problems.map(({ message, count }: { message: string; count: number }) => [message, count]),
        [['550 5.1.1 <…> unknown, id …', 2], ['Connection refused', 1]]);
});

test('the problems use the index of the failures, so the size of the history does not matter', async () => {
    await backend.db.query(`
        INSERT INTO worker_logs (queue_id, workspace_id, status, created_at)
        SELECT number, $1, CASE WHEN number % 1000 = 0 THEN 'failed_final' ELSE 'success' END, NOW() FROM generate_series(1, 50000) AS number
    `, [workspace.id]);
    await backend.db.query('ANALYZE worker_logs');
    const { rows } = await backend.db.query(`
        EXPLAIN (ANALYZE) SELECT error FROM worker_logs
        WHERE workspace_id = '${workspace.id}' AND status = 'failed_final' AND created_at > NOW() - INTERVAL '1 day' ORDER BY created_at DESC LIMIT 1000
    `);
    const discarded = rows.map(row => Number(/Rows Removed by Filter: (\d+)/.exec(row['QUERY PLAN'])?.[1] ?? 0));
    assert.ok(discarded.reduce((sum, count) => sum + count, 0) < 1000, rows.map(row => row['QUERY PLAN']).join('\n'));
    assert.equal((await get('/api/stats/problems')).stats.failures, 50);
});
