import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/api/client.ts';
import { expiresAt, SessionRenewal } from '../src/session/session-renewal.ts';
import { SessionStore, type User } from '../src/session/session-store.ts';

const USER = { id: '1', email: 'ana@example.com', workspaceId: '2', permissions: [], isOwner: false } as unknown as User;
const HOUR = 60 * 60_000;
const NOW = Date.UTC(2026, 11, 8, 12);

/** A token as the backend makes it: only its content matters to the dashboard. */
const tokenUntil = (time: number) => `x.${Buffer.from(JSON.stringify({ exp: Math.floor(time / 1000) })).toString('base64url')}.y`;

function setUp(expiry: number, renew: () => Promise<{ token: string }>) {
    const values = new Map<string, string>();
    const sessions = new SessionStore({ getItem: name => values.get(name) ?? null, setItem: (name, value) => { values.set(name, value); }, removeItem: name => { values.delete(name); } });
    sessions.open({ token: tokenUntil(expiry), user: USER });
    let calls = 0;
    const renewal = new SessionRenewal({ sessions, renew: () => { calls++; return renew(); }, now: () => NOW, isVisible: () => true });
    return { sessions, renewal, calls: () => calls };
}

test('the expiry is read from the token, and a token that cannot be read has none', () => {
    assert.equal(expiresAt(tokenUntil(NOW)), NOW);
    for (const token of ['', 'a.b.c', 'x.e30.y', `x.${Buffer.from('{"exp":"soon"}').toString('base64url')}.y`]) assert.equal(expiresAt(token), undefined, token);
});

test('a session is renewed in its last 12 hours, and not before', async () => {
    const fresh = setUp(NOW + 20 * HOUR, async () => ({ token: tokenUntil(NOW + 24 * HOUR) }));
    await fresh.renewal.check();
    assert.equal(fresh.calls(), 0);

    const old = setUp(NOW + 2 * HOUR, async () => ({ token: tokenUntil(NOW + 24 * HOUR) }));
    await old.renewal.check();
    assert.equal(old.sessions.get()?.token, tokenUntil(NOW + 24 * HOUR));
    assert.equal(old.sessions.get()?.user.email, USER.email, 'the user does not change');
});

test('simultaneous checks renew once, and a session closed meanwhile stays closed', async () => {
    let answer: (value: { token: string }) => void = () => {};
    const { sessions, renewal, calls } = setUp(NOW + HOUR, () => new Promise(resolve => { answer = resolve; }));
    const checks = [renewal.check(), renewal.check()];
    sessions.close();
    answer({ token: tokenUntil(NOW + 24 * HOUR) });
    await Promise.all(checks);
    assert.equal(calls(), 1);
    assert.equal(sessions.get(), undefined);
});

test('a failure keeps the session for the next check: a refused session is ended by the client of the API', async () => {
    const { sessions, renewal } = setUp(NOW + HOUR, () => Promise.reject(new ApiError(0, 'errors.no_answer')));
    await renewal.check();
    assert.equal(sessions.get()?.token, tokenUntil(NOW + HOUR));
});

test('a hidden tab does not renew: the visible one does, and the others read its token', async () => {
    const values = new Map<string, string>();
    const sessions = new SessionStore({ getItem: name => values.get(name) ?? null, setItem: (name, value) => { values.set(name, value); }, removeItem: name => { values.delete(name); } });
    sessions.open({ token: tokenUntil(NOW + HOUR), user: USER });
    let calls = 0;
    const renewal = new SessionRenewal({ sessions, renew: async () => { calls++; return { token: 'new' }; }, now: () => NOW, isVisible: () => false });
    await renewal.check();
    assert.equal(calls, 0);
});
