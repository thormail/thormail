import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer, request as plainRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { createLogger } from '@thormail/shared/logger';
import { type Post, StatusDispatcher } from '../../src/webhooks/dispatcher.ts';
import { postToPublic } from '../../src/webhooks/public-request.ts';
import { signBody } from '../../src/webhooks/signature.ts';
import { type StatusEvent, StatusEventStore } from '../../src/webhooks/status-events.ts';
import { createEnvironment } from './environment.ts';

const URL_A = 'https://a.example.com/status?token=secret';
const logger = createLogger({ service: 'test', level: 'error' });

let env: Awaited<ReturnType<typeof createEnvironment>>;
let workspace: string;
let dispatchers: { stop: () => Promise<void> }[];

before(async () => { env = await createEnvironment(); });
after(() => env?.close());
beforeEach(async () => {
    dispatchers = [];
    await env.db.query('TRUNCATE status_events, status_destinations');
    workspace = await env.createWorkspace();
});
afterEach(() => Promise.all(dispatchers.map(dispatcher => dispatcher.stop())));

interface Call {
    url: string;
    workspaceId: string;
    events: StatusEvent[];
    signature: string;
    body: string;
}

/** A part of a worker that sends to an application of the test. */
function start(answer: (call: Call) => number | Promise<number>) {
    const calls: Call[] = [];
    const post: Post = async (url, { body, headers }) => {
        const call = { url, ...JSON.parse(body) as Pick<Call, 'workspaceId' | 'events'>, signature: headers['x-thormail-signature'] ?? '', body };
        calls.push(call);
        return answer(call);
    };
    const dispatcher = new StatusDispatcher({ store: new StatusEventStore(env.db), post, logger });
    const ended = dispatcher.run();
    const stop = () => { dispatcher.stop(); return ended; };
    dispatchers.push({ stop });
    return { calls, stop, takeNoMore: () => dispatcher.stop(), received: () => calls.flatMap(({ events }) => events.map(({ eventId }) => eventId)) };
}

/** Messages that were sent, so each one has an event. */
async function addEvents(count: number, { url = URL_A, workspaceId = workspace } = {}): Promise<string[]> {
    const { rows } = await env.db.query<{ request_id: string }>(`
        INSERT INTO email_queue (workspace_id, payload, status, request_id, webhook_url)
        SELECT $1, '{"to":"user@example.com"}', 'processing', gen_random_uuid(), $3 FROM generate_series(1, $2) RETURNING request_id
    `, [workspaceId, count, url]);
    const ids = rows.map(row => row.request_id);
    await env.db.query("UPDATE email_queue SET status = 'completed', provider_identifier = 'test:fake' WHERE request_id = ANY($1)", [ids]);
    return ids;
}

const pending = async () => (await env.db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM status_events')).rows[0]!.count;
const state = async () => (await env.db.query<{ failures: number; batch_size: number; wait: number }>(
    'SELECT failures, batch_size, ROUND(EXTRACT(EPOCH FROM next_attempt_at - NOW()))::int AS wait FROM status_destinations'
)).rows;
/** The time of the next try arrives. */
const skipWait = () => env.db.query('UPDATE status_destinations SET next_attempt_at = NOW()');

test('the events of a destination travel together, signed with the key of their workspace, and leave when they are received', async () => {
    const ids = await addEvents(250);
    const { calls } = start(() => 204);
    await env.until(async () => await pending() === 0);
    assert.deepEqual(calls.map(({ events }) => events.length), [100, 100, 50]);
    assert.deepEqual(calls.flatMap(({ events }) => events.map(({ id }) => id)).sort(), [...ids].sort());
    assert.deepEqual(await state(), [], 'a destination that works leaves nothing behind');

    const [{ url, workspaceId, events, signature, body }] = calls as [Call];
    assert.deepEqual([url, workspaceId], [URL_A, workspace]);
    assert.deepEqual(Object.keys(events[0]!).sort(), ['adapterId', 'date', 'event', 'eventId', 'id']);
    assert.deepEqual([events[0]!.event, events[0]!.adapterId], ['sent', 'test:fake']);
    const { rows: keys } = await env.db.query<{ api_key: string }>('SELECT api_key FROM workspaces WHERE id = $1', [workspace]);
    const [, time, hash] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature) ?? [];
    assert.ok(Math.abs(Number(time) - Date.now() / 1000) < 30);
    assert.equal(hash, createHmac('sha256', keys[0]!.api_key).update(`${time}.${body}`).digest('hex'));
    assert.equal(signBody('a', 'key', 1_000_500), 't=1000,v1=703b2c9046a2f2210667b640fcca6c0d3af8ccac3e4f86ab102c044c0532d974');
});

test('an application that is down waits longer each time, gets nothing in between, and loses nothing', async () => {
    const ids = await addEvents(120);
    let isDown = true;
    const { calls } = start(() => {
        if (isDown) throw new Error('refused');
        return 200;
    });
    for (const [index, wait] of [30, 60, 300, 900, 900].entries()) {
        await env.until(async () => (await state())[0]?.failures === index + 1);
        const [current] = await state();
        assert.ok(Math.abs(current!.wait - wait) <= 2, `failure ${index + 1} waits ${current!.wait}`);
        assert.equal(calls.length, index + 1);
        await skipWait();
    }
    isDown = false;
    await skipWait();
    await env.until(async () => await pending() === 0);
    const told = new Set(calls.slice(5).flatMap(({ events }) => events.map(({ id }) => id)));
    assert.deepEqual([...told].sort(), [...ids].sort());
});

test('one event that the application always refuses ends up alone, and the others arrive', async () => {
    const [bad] = await addEvents(1);
    await addEvents(149);
    const application = start(({ events }) => events.some(({ id }) => id === bad) ? 500 : 200);
    await env.until(async () => {
        await skipWait();
        return await pending() === 1;
    }, 60_000);
    assert.ok(application.calls.length < 60, `${application.calls.length} requests`);
    const { rows } = await env.db.query('SELECT request_id FROM status_events');
    assert.deepEqual(rows, [{ request_id: bad }]);

    const [fresh] = await addEvents(1);
    await env.until(async () => {
        await skipWait();
        return application.calls.some(({ events }) => events.length === 1 && events[0]!.id === fresh);
    });
});

test('a slow or broken application does not delay the others, not even of the same workspace', async () => {
    const release = Promise.withResolvers<number>();
    for (const name of ['s1', 's2', 's3', 's4', 's5', 's6']) await addEvents(1, { url: `https://${name}.example.com/` });
    const { calls } = start(({ url }) => url.startsWith('https://s') ? release.promise : 200);
    await env.until(async () => calls.length === 2);
    const other = await env.createWorkspace();
    await addEvents(10, { url: 'https://fast.example.com/', workspaceId: other });
    await env.until(async () => calls.some(({ url }) => url === 'https://fast.example.com/'));
    assert.equal(calls.filter(({ url }) => url.startsWith('https://s')).length, 2, 'one workspace never uses all the requests');
    release.resolve(200);
    await env.until(async () => await pending() === 0);
});

test('several workers never call one destination at the same time, and each event is sent once', async () => {
    for (let index = 0; index < 8; index++) await addEvents(130, { url: `https://d${index}.example.com/`, workspaceId: await env.createWorkspace() });
    const open = new Set<string>();
    let collisions = 0;
    const answer = async ({ url }: Call) => {
        if (open.has(url)) collisions++;
        open.add(url);
        await new Promise(resolve => { setTimeout(resolve, 20); });
        open.delete(url);
        return 200;
    };
    const workers = [start(answer), start(answer), start(answer)];
    await env.until(async () => await pending() === 0);
    const all = workers.flatMap(worker => worker.received());
    assert.equal(collisions, 0);
    assert.deepEqual([all.length, new Set(all).size], [8 * 130, 8 * 130]);
});

test('what arrives during a request is not lost, and the events of a worker that died are sent by another one', async () => {
    const answered = Promise.withResolvers<number>();
    // So a failure of the test does not wait for ever.
    setTimeout(() => answered.resolve(500), 30_000).unref();
    await addEvents(3);
    const first = start(() => answered.promise);
    await env.until(async () => first.calls.length === 1);
    first.takeNoMore();
    await addEvents(2);
    const second = start(() => 200);
    await new Promise(resolve => { setTimeout(resolve, 1_500); });
    assert.equal(second.calls.length, 0, 'the destination belongs to the first worker');

    await env.db.query("UPDATE status_destinations SET claimed_until = NOW() - INTERVAL '1 second'");
    await env.until(async () => await pending() === 0);
    assert.equal(new Set(second.received()).size, 5);
    assert.ok(first.received().every(id => second.received().includes(id)), 'a repeated event has the same ID');

    // The first one was only slow: its late answer must not delete or unlock anything of others.
    await second.stop();
    await addEvents(4);
    await new StatusEventStore(env.db).claim([]);
    const before = await env.db.query('SELECT * FROM status_destinations');
    answered.resolve(500);
    await first.stop();
    assert.deepEqual((await env.db.query('SELECT * FROM status_destinations')).rows, before.rows);
    assert.equal(await pending(), 4);
});

test('the events of a deleted workspace are not sent', async () => {
    await addEvents(2);
    await env.db.query('DELETE FROM workspaces WHERE id = $1', [workspace]);
    const { calls } = start(() => 200);
    await env.until(async () => await pending() === 0);
    assert.equal(calls.length, 0);
});

test('a worker without the new tables still sends the messages, and one with them never calls its own network', async () => {
    await env.configure(workspace, 'test:fake');
    await env.db.query('ALTER TABLE status_events RENAME TO hidden_events');
    const id = await env.enqueue(workspace);
    const worker = env.startWorker();
    await env.until(async () => (await env.job(id)).status === 'completed' && worker.output().includes('The status events cannot be read'));
    await env.db.query('ALTER TABLE hidden_events RENAME TO status_events');

    let calls = 0;
    const server = createServer((_request, response) => { calls++; response.end(); });
    const port = await listen(server);
    await addEvents(1, { url: `https://127.0.0.1:${port}/status?token=secret` });
    await env.until(async () => (await state())[0]?.failures === 1, 30_000);
    assert.equal(calls, 0);
    assert.match(worker.output(), /The address is not public/);
    assert.doesNotMatch(worker.output(), /token=secret/);
    assert.equal(await worker.stop(), 0);
    server.close();
});

async function listen(server: Server): Promise<number> {
    await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
    return (server.address() as AddressInfo).port;
}

test('a request checks where a name points, follows nothing, reads no body and ends in time', async () => {
    const requests: { path: string | undefined; body: string; type: string | undefined }[] = [];
    const server = createServer(async (request, response) => {
        let body = '';
        for await (const chunk of request) body += String(chunk);
        requests.push({ path: request.url, body, type: request.headers['content-type'] });
        if (request.url === '/redirect') response.writeHead(302, { location: '/ok' }).end();
        else if (request.url === '/endless') {
            response.writeHead(200);
            const timer = setInterval(() => response.write('a'.repeat(1_000)), 5);
            response.on('close', () => clearInterval(timer));
        } else if (request.url !== '/silent') response.writeHead(202).end();
    });
    const port = await listen(server);
    const local = { timeoutMs: 500, resolve: async () => ['127.0.0.1'], isAllowed: () => true, request: plainRequest as never };
    const call = (path: string, options: object = {}) => postToPublic(`http://app.example.com:${port}${path}`, { body: '{"a":"ñ"}', headers: {} }, { ...local, ...options });

    assert.deepEqual([await call('/ok'), await call('/redirect'), await call('/endless')], [202, 302, 200]);
    assert.deepEqual(requests.map(({ path }) => path), ['/ok', '/redirect', '/endless']);
    assert.deepEqual([requests[0]!.body, requests[0]!.type], ['{"a":"ñ"}', 'application/json']);

    const startedAt = performance.now();
    await assert.rejects(call('/silent'), /No answer in 500 ms/);
    await assert.rejects(call('/ok', { resolve: () => new Promise(() => undefined) }), /not found in time/);
    assert.ok(performance.now() - startedAt < 2_500);

    const count = requests.length;
    for (const addresses of [['127.0.0.1'], ['8.8.8.8', '10.0.0.1'], ['::ffff:127.0.0.1'], ['169.254.169.254']]) {
        await assert.rejects(postToPublic(`http://app.example.com:${port}/ok`, { body: '', headers: {} }, { timeoutMs: 500, resolve: async () => addresses, request: plainRequest as never }), /not public/);
    }
    await assert.rejects(call('/ok', { resolve: async () => [] }), /no address/);
    assert.equal(requests.length, count);
    server.closeAllConnections();
    server.close();
});
