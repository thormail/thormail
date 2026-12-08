import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { createLogger } from '../src/logger.ts';
import { SignalListener } from '../src/signals.ts';

class FakeClient extends EventEmitter {
    readonly queries: string[] = [];
    isEnded = false;
    readonly works: boolean;
    constructor(works = true) {
        super();
        this.works = works;
    }
    async connect() { if (!this.works) throw new Error('refused'); }
    async query(sql: string) { this.queries.push(sql); }
    async end() { this.isEnded = true; }
}

function start(clients: FakeClient[]) {
    const lines: string[] = [];
    let used = 0;
    let lostCount = 0;
    const listener = new SignalListener<{ one: { id: number }; two: null }>({
        createClient: () => clients[Math.min(used++, clients.length - 1)]!,
        logger: createLogger({ service: 'test', write: line => { lines.push(line); } }),
        onLost: () => { lostCount++; }
    });
    return { listener, lines, used: () => used, lostCount: () => lostCount };
}

test('each signal reaches its handlers, and a broken one changes nothing', async () => {
    const client = new FakeClient();
    const { listener, lines } = start([client]);
    const received: unknown[] = [];
    listener.on('one', data => { received.push(data.id); });
    listener.on('one', data => { received.push(-data.id); });
    listener.on('two', data => { received.push(data); });
    await listener.connect();
    assert.deepEqual(client.queries, ['LISTEN "one"', 'LISTEN "two"']);

    client.emit('notification', { channel: 'one', payload: '{"id":1}' });
    client.emit('notification', { channel: 'one', payload: 'not json' });
    client.emit('notification', { channel: 'two', payload: '' });
    assert.deepEqual(received, [1, -1, null]);
    assert.match(lines.join(), /"channel":"one"/);
    await listener.close();
    client.emit('end');
    assert.equal(client.isEnded, true);
});

test('a lost connection is replaced once and listens again', async () => {
    const [first, second] = [new FakeClient(), new FakeClient()];
    const { listener, used, lostCount } = start([first, second]);
    listener.on('one', () => {});
    await listener.connect();
    first.emit('error', new Error('cut'));
    first.emit('end');
    await setImmediate();
    assert.deepEqual([used(), first.isEnded, second.queries, lostCount()], [2, true, ['LISTEN "one"'], 0]);
    await listener.close();
});

test('the caller knows when the database does not come back in a minute', async context => {
    const first = new FakeClient();
    const { listener, lostCount } = start([first, new FakeClient(false)]);
    await listener.connect();
    context.mock.timers.enable({ apis: ['Date'] });
    first.emit('end');
    context.mock.timers.tick(61_000);
    await setImmediate();
    assert.equal(lostCount(), 1);
});

test('the first connection fails with the error of the database', async () => {
    const { listener, lostCount } = start([new FakeClient(false)]);
    await assert.rejects(listener.connect(), /refused/);
    assert.equal(lostCount(), 0);
});
