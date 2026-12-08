import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { io } from 'socket.io-client';
import { LiveConnection } from '../src/data/live-connection.ts';

class FakeSocket extends EventEmitter {
    active = true;
    isClosed = false;
    attempts = 1;
    connect() { this.attempts++; }
    close() { this.isClosed = true; }
}

function create() {
    const sockets: FakeSocket[] = [];
    const asked: unknown[] = [];
    const connect = () => {
        sockets.push(new FakeSocket());
        return sockets.at(-1);
    };
    const live = new LiveConnection({
        url: 'https://api.example.com', getToken: () => 'a', queries: { invalidate: topics => { asked.push(topics ?? 'all'); } },
        load: async () => ({ io: connect as unknown as typeof io })
    });
    return { live, sockets, asked };
}

beforeEach(() => mock.timers.enable({ apis: ['setInterval', 'setTimeout'] }));
afterEach(() => mock.timers.reset());

test('what the server announces is asked again, and everything after a connection', async () => {
    const { live, sockets, asked } = create();
    const states: boolean[] = [];
    live.subscribe(() => states.push(live.isConnected()));
    await live.open();
    sockets[0]!.emit('connect');
    sockets[0]!.emit('changed', ['queue']);
    assert.deepEqual(asked, ['all', ['queue']]);
    sockets[0]!.emit('disconnect');
    live.close();
    assert.deepEqual([states, sockets[0]!.isClosed], [[true, false], true]);
});

test('without a connection it asks from time to time, and stops when the session ends', async () => {
    const { live, sockets, asked } = create();
    await live.open();
    mock.timers.tick(60_000);
    assert.equal(asked.length, 2);
    sockets[0]!.emit('connect');
    mock.timers.tick(60_000);
    assert.equal(asked.length, 3);
    live.close();
    mock.timers.tick(60_000);
    assert.equal(asked.length, 3);
});

test('a connection that the server refused is tried again, but not after the session ends', async () => {
    const { live, sockets } = create();
    await live.open();
    const [socket] = sockets;
    socket!.emit('connect_error');
    mock.timers.tick(10_000);
    assert.equal(socket!.attempts, 1, 'the library tries again by itself');
    socket!.active = false;
    socket!.emit('connect_error');
    mock.timers.tick(10_000);
    assert.equal(socket!.attempts, 2);
    socket!.emit('connect_error');
    live.close();
    mock.timers.tick(10_000);
    assert.equal(socket!.attempts, 2);
});

test('a session that ends while the library loads opens nothing, and two sessions open one connection', async () => {
    const { live, sockets } = create();
    const first = live.open();
    live.close();
    await first;
    assert.equal(sockets.length, 0);
    await Promise.all([live.open(), live.open()]);
    assert.equal(sockets.length, 1);
    live.close();
});
