import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiClient, ApiError } from '../src/api/client.ts';
import { describeError } from '../src/i18n/translate.ts';
import { followSession } from '../src/session/follow-session.ts';
import { SessionStore, type User } from '../src/session/session-store.ts';

const USER: User = {
    id: '1', email: 'ana@example.com', firstName: 'Ana', birthday: null, bio: null, tagline: null, workspaceId: '2', workspaceName: 'Shop',
    role: { id: '3', preset: 'admin', name: null }, permissions: ['home.view'], isOwner: false
};

function createStorage(values: Record<string, string> = {}) {
    const map = new Map(Object.entries(values));
    return {
        getItem: (name: string) => map.get(name) ?? null,
        setItem: (name: string, value: string) => { map.set(name, value); },
        removeItem: (name: string) => { map.delete(name); }
    };
}

function createClient(sessions: SessionStore, answer: () => Promise<Response>) {
    const requests: { url: string; init: RequestInit }[] = [];
    const client = new ApiClient({
        baseUrl: 'https://api.example.com',
        getToken: () => sessions.get()?.token,
        onSessionEnd: () => sessions.expire(),
        fetch: (url, init = {}) => {
            requests.push({ url: String(url), init });
            return answer();
        }
    });
    return { client, requests };
}

test('a session of the previous dashboard stays open, and a damaged one is ignored', () => {
    assert.equal(new SessionStore(createStorage({ thormail_token: 'a', thormail_user: JSON.stringify(USER) })).get()?.user.email, USER.email);
    for (const user of ['{', 'null', '3']) assert.equal(new SessionStore(createStorage({ thormail_token: 'a', thormail_user: user })).get(), undefined);
});

test('the session is saved, changed and closed, and the listeners know it', () => {
    const storage = createStorage();
    const sessions = new SessionStore(storage);
    let changes = 0;
    const stop = sessions.subscribe(() => { changes++; });
    sessions.open({ token: 'a', user: USER });
    const role = { id: '4', preset: null, name: 'Support' };
    sessions.update({ token: 'b', user: { role } });
    assert.deepEqual(new SessionStore(storage).get(), { token: 'b', user: { ...USER, role } });
    sessions.close();
    stop();
    sessions.open({ token: 'c', user: USER });
    assert.equal(changes, 3);
});

test('the requests carry the session, and the empty filters are not sent', async () => {
    const sessions = new SessionStore(createStorage());
    sessions.open({ token: 'a', user: USER });
    const { client, requests } = createClient(sessions, async () => Response.json({ jobs: [] }));
    assert.deepEqual(await client.get('/api/queue/jobs', { page: 2, status: undefined }), { jobs: [] });
    assert.equal(requests[0]?.url, 'https://api.example.com/api/queue/jobs?page=2');
    assert.deepEqual(requests[0]?.init.headers, { Authorization: 'Bearer a' });
});

test('a session that the server does not accept is closed, but not the one opened after it', async () => {
    const sessions = new SessionStore(createStorage());
    sessions.open({ token: 'a', user: USER });
    const { client } = createClient(sessions, async () => Response.json({ error: 'auth.session_expired' }, { status: 401 }));
    const late = client.get('/api/members');
    sessions.update({ token: 'b' });
    await assert.rejects(late, { status: 401, message: 'auth.session_expired' });
    assert.equal(sessions.get()?.token, 'b');
    await assert.rejects(client.get('/api/members'));
    assert.equal(sessions.get(), undefined);
});

test('every failure is an ApiError with a text for the user', async () => {
    const sessions = new SessionStore(createStorage());
    const failures = [
        { answer: async () => { throw new TypeError('fetch failed'); }, status: 0, message: 'errors.no_answer' },
        { answer: async () => new Response('<html>', { status: 502 }), status: 502, message: 'errors.unexpected' },
        { answer: async () => Response.json({ error: 'auth.account_locked', remaining: 3 }, { status: 429 }), status: 429, message: 'auth.account_locked' }
    ];
    for (const { answer, status, message } of failures) {
        await assert.rejects(createClient(sessions, answer).client.post('/api/auth/login'), (error: unknown) => {
            assert.ok(error instanceof ApiError);
            assert.deepEqual([error.status, error.message], [status, message]);
            return true;
        });
    }
});

test('another tab can end this session, but not change its workspace', () => {
    const storage = createStorage();
    const [here, there] = [new SessionStore(storage), new SessionStore(storage)];
    there.open({ token: 'a', user: USER });
    here.sync();
    assert.equal(here.get()?.token, 'a');
    there.update({ token: 'b', user: { workspaceId: '3' } });
    here.sync();
    assert.deepEqual([here.get()?.token, here.get()?.user.workspaceId], ['a', '2']);
    there.close();
    here.sync();
    assert.equal(here.get(), undefined);
});

test('a session that ended never closes the new one of another tab', () => {
    const storage = createStorage();
    const [here, there] = [new SessionStore(storage), new SessionStore(storage)];
    there.open({ token: 'old', user: USER });
    here.sync();
    there.open({ token: 'new', user: USER });
    here.expire(); // Before it knows about the other tab.
    assert.deepEqual([here.get()?.token, new SessionStore(storage).get()?.token], ['new', 'new']);
    there.open({ token: 'newer', user: USER });
    here.sync();
    assert.equal(here.get()?.token, 'newer');
    here.expire();
    there.sync();
    assert.deepEqual([here.get(), there.get()], [undefined, undefined]);
});

test('the data of one user or workspace is never shown to another', () => {
    const sessions = new SessionStore(createStorage());
    const done: string[] = [];
    followSession({ sessions, queries: { clear: () => { done.push('clear'); } }, live: { open: async () => { done.push('open'); }, close: () => { done.push('close'); } } });
    const after = (change: () => void) => {
        done.length = 0;
        change();
        return done.join(' ');
    };
    assert.equal(after(() => sessions.open({ token: 'a', user: USER })), 'clear close open');
    assert.equal(after(() => sessions.update({ user: { firstName: 'Eva' } })), '');
    assert.equal(after(() => sessions.update({ token: 'b' })), 'close open', 'a new password keeps the screen');
    assert.equal(after(() => sessions.update({ token: 'c', user: { workspaceId: '3' } })), 'clear close open');
    assert.equal(after(() => sessions.close()), 'clear close');
});

test('every error has a text in the language of the user', () => {
    assert.equal(describeError('es', new ApiError(409, 'Only a pending job can be discarded')), 'Esto cambió mientras lo mirabas. Ciérralo y ábrelo de nuevo.');
    assert.equal(describeError('en', new ApiError(429, 'auth.account_locked', { remaining: 3 })), 'Too many attempts. Try again in 3 minutes.');
    for (const error of [new ApiError(500, 'relation does not exist'), new TypeError('x is undefined')]) {
        assert.equal(describeError('en', error), 'Something failed in the server. Try again in a moment.');
    }
});

test('a session saved by an older version opens without permissions until the server gives them', () => {
    const old = { ...USER, role: 'owner', permissions: undefined, isOwner: undefined };
    const { user } = new SessionStore(createStorage({ thormail_token: 'a', thormail_user: JSON.stringify(old) })).get()!;
    assert.deepEqual([user.role, user.permissions, user.isOwner], [null, [], false]);
});
