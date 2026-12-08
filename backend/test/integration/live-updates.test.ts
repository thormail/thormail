import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { io, type Socket } from 'socket.io-client';
import { startBackend, type Workspace } from './helpers.ts';

let backend: Awaited<ReturnType<typeof startBackend>>;
const sockets: Socket[] = [];
before(async () => { backend = await startBackend(); });
after(async () => {
    for (const socket of sockets) socket.close();
    await backend?.stop();
});

/** Opens a connection as the dashboard does. `error` is the reason if the backend does not accept it. */
async function connect(auth: object) {
    const socket = io(backend.url, { auth, reconnection: false, transports: ['websocket'] });
    sockets.push(socket);
    const events: string[][] = [];
    socket.on('changed', (topics: string[]) => { events.push(topics); });
    const error = await new Promise<string | undefined>(resolve => {
        socket.once('connect', () => resolve(undefined));
        socket.once('connect_error', reason => resolve(reason.message));
    });
    return { error, events };
}

const send = ({ id, apiKey }: Workspace) => backend.request('POST', '/v1/send', {
    headers: { 'x-workspace-id': id, 'x-api-key': apiKey }, body: { to: 'user@example.com', subject: 'Hello', body: 'Text' }
});

test('live updates need a valid session', async () => {
    const member = await backend.createUser(await backend.createWorkspace(), 'member');
    assert.equal((await connect({ token: member })).error, undefined);
    assert.equal((await connect({})).error, 'auth.invalid_token');
    assert.equal((await connect({ token: 'invalid' })).error, 'auth.invalid_token');

    await backend.db.query("UPDATE users SET status = 'suspended' WHERE NOT is_owner");
    assert.equal((await connect({ token: member })).error, 'auth.session_expired');
});

test('only the workspace with new messages is told, once for many messages, and its numbers are already new', async () => {
    const [busy, quiet] = [await backend.createWorkspace(), await backend.createWorkspace()];
    const token = await backend.createUser(busy, 'member');
    const readTotal = async () => (await backend.request('GET', '/api/queue/stats', { token })).json.pending;
    const watcher = await connect({ token });
    const other = await connect({ token: await backend.createUser(quiet, 'admin') });
    assert.equal(await readTotal(), 0);

    const answers = await Promise.all(Array.from({ length: 30 }, () => send(busy)));
    assert.ok(answers.every(({ status }) => status === 202), answers[0]?.text);
    await backend.until(() => watcher.events.length > 0);
    assert.deepEqual(watcher.events, [['queue']]);
    assert.equal(await readTotal(), 30);
    assert.deepEqual(other.events, []);
});

test('a change of a global template is for everybody, and one of a workspace only for it', async () => {
    const workspace = await backend.createWorkspace();
    const watcher = await connect({ token: await backend.createUser(await backend.createWorkspace(), 'member') });
    const token = await backend.createOwnerToken(workspace);
    const { json } = await backend.request('POST', '/api/templates', { token, body: { name: 'Welcome', scope: 'global' } });
    await backend.request('PUT', `/api/templates/${json.id}`, { token, body: { subject: 'Hello' } });
    await backend.until(() => watcher.events.flat().includes('templates'));

    const inside = await connect({ token });
    const before = watcher.events.flat().length;
    const { json: own } = await backend.request('POST', '/api/templates', { token, body: { name: 'Mine' } });
    await backend.request('PUT', `/api/templates/${own.id}`, { token, body: { subject: 'Hello' } });
    await backend.until(() => inside.events.flat().includes('templates'));
    assert.equal(watcher.events.flat().length, before);
});
