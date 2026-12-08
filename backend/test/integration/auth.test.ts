import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { PRESET_PERMISSIONS } from '@thormail/shared/permissions';
import { startBackend } from './helpers.ts';

const PASSWORD = 'Correct-horse1!';
let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: { id: string; apiKey: string };
let email: string;
let userId: string;

before(async () => {
    backend = await startBackend();
    workspace = await backend.createWorkspace();
});
after(() => backend?.stop());

beforeEach(async () => {
    email = `${crypto.randomUUID()}@example.com`;
    const { rows } = await backend.db.query(
        'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id', [email, await bcrypt.hash(PASSWORD, 4)]
    );
    userId = rows[0].id;
    await backend.addMember(workspace, userId, 'admin');
    await backend.db.query('DELETE FROM attempt_counters');
});

let address = 0;
/** Each call comes from another address, unless the test is about the address. */
const post = (path: string, body: object, { token, from = `10.0.0.${address++}` }: { token?: string; from?: string } = {}) =>
    backend.request('POST', `/api/auth/${path}`, { token, body, headers: { 'x-forwarded-for': from } });
const login = (password = PASSWORD, from?: string) => post('login', { email, password }, from ? { from } : {});
const members = (token: string) => backend.request('GET', '/api/workspace', { token });

test('the login opens a session with the data that the dashboard needs', async () => {
    const { status, json } = await login();
    assert.equal(status, 200);
    assert.deepEqual(json.user, {
        id: userId, email, firstName: null, birthday: null, bio: null, tagline: null,
        workspaceId: workspace.id, workspaceName: 'Test', isOwner: false,
        role: { id: json.user.role.id, preset: 'admin', name: null }, permissions: [...PRESET_PERMISSIONS.admin]
    });
    const me = await backend.request('GET', '/api/auth/me', { token: json.token });
    assert.deepEqual(me.json.user, json.user, 'the dashboard reads it again when it opens');
    assert.equal((await members(json.token)).status, 200);
});

test('a session ends when the user is suspended or leaves the workspace, and the role is always the current one', async () => {
    const { token } = (await login()).json;
    const rules = () => backend.request('GET', '/api/adapter-rules', { token });
    assert.equal((await rules()).status, 200);
    await backend.changeRole(workspace, userId, 'member');
    assert.equal((await rules()).status, 403);

    await backend.db.query("UPDATE users SET status = 'suspended' WHERE id = $1", [userId]);
    assert.equal((await members(token)).json.error, 'auth.session_expired');
    await backend.db.query("UPDATE users SET status = 'active' WHERE id = $1", [userId]);
    assert.equal((await members(token)).status, 200);
    await backend.db.query('DELETE FROM workspace_members WHERE user_id = $1', [userId]);
    assert.equal((await members(token)).status, 401);
    assert.equal((await members('invalid')).json.error, 'auth.invalid_token');
});

const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { exp: number; s: number };

test('a session is renewed while it is used, up to 30 days after the sign-in, and still ends at once when it is revoked', async () => {
    const { json: signedIn } = await login();
    const { status, json: renewed } = await post('renew', {}, { token: signedIn.token });
    assert.equal(status, 200);
    assert.ok(claimsOf(renewed.token).exp >= claimsOf(signedIn.token).exp);
    assert.equal(claimsOf(renewed.token).s, claimsOf(signedIn.token).s, 'the time of the sign-in does not move');
    assert.equal((await members(renewed.token)).status, 200);

    const now = Math.floor(Date.now() / 1000);
    const session = { userId, email, workspaceId: workspace.id, v: 0 };
    assert.equal((await post('renew', {}, { token: backend.signToken({ ...session, s: now - 29 * 86_400 }, 3600) })).status, 200);
    assert.equal((await post('renew', {}, { token: backend.signToken({ ...session, s: now - 31 * 86_400 }, 3600) })).status, 401, 'a new sign-in after 30 days');
    const older = (await post('renew', {}, { token: backend.signToken(session, 3600) })).json.token;
    assert.ok(Math.abs(claimsOf(older).s - now) < 5, 'a token of the previous version counts from when it was made');

    await backend.db.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [userId]);
    assert.equal((await post('renew', {}, { token: renewed.token })).status, 401, 'signing out elsewhere also ends the renewals');
});

test('an account is locked after 5 failures, also when they are simultaneous', async () => {
    const answers = await Promise.all(Array.from({ length: 12 }, () => login('wrong')));
    assert.equal(answers.filter(answer => answer.status === 401).length, 4);
    const locked = await login();
    assert.equal(locked.status, 429);
    assert.equal(locked.json.error, 'auth.account_locked');
    assert.equal(locked.json.remaining, 30);

    await backend.db.query('UPDATE attempt_counters SET expires_at = NOW()');
    assert.equal((await login()).status, 200);
});

test('one address can try 5 logins per minute, and inventing a forwarded address does not help', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await login(PASSWORD, `1.2.3.${i}, 9.9.9.9`)).status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
});

test('the password is recovered with the code of the email, only once, and the open sessions end', async () => {
    await backend.db.query(
        "INSERT INTO app_settings (key, value) VALUES ('transactional_workspace_id', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
        [JSON.stringify(workspace.id)]
    );
    const { token } = (await login()).json;
    assert.equal((await post('forgot-password', { email })).status, 200);
    const message = await backend.until(async () => (await backend.db.query("SELECT payload FROM email_queue WHERE payload->>'to' = $1", [email])).rows[0]);
    const otp = /\d{6}(?=<\/p>)/.exec(message.payload.body)?.[0];

    const newPassword = 'Another-horse2!';
    const reset = (code: unknown) => post('reset-password', { email, otp: code, newPassword });
    assert.equal((await reset('000000')).json.error, 'auth.reset_password_invalid_otp');
    assert.equal((await post('reset-password', { email, otp, newPassword: 'weak' })).json.error, 'auth.error_password_policy');
    assert.equal((await post('reset-password', { email, otp, newPassword: `A1!${'a'.repeat(70)}` })).json.error, 'auth.error_password_policy', 'bcrypt would read only 72 bytes');
    const results = await Promise.all([reset(otp), reset(otp)]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
    assert.equal((await members(token)).status, 401);
    assert.equal((await login()).status, 401);
    assert.equal((await login(newPassword)).status, 200);
});

test('nobody can read the code of another person in the queue or the API', async () => {
    await post('forgot-password', { email });
    const job = await backend.until(async () => (await backend.db.query("SELECT id, request_id FROM email_queue WHERE payload->>'to' = $1", [email])).rows[0]);
    await backend.db.query("UPDATE email_queue SET status = 'completed', response = '{\"id\":\"x\",\"compiled\":{\"body\":\"123456\"}}' WHERE id = $1", [job.id]);
    for (const token of [await backend.createUser(workspace, 'member'), await backend.createOwnerToken(workspace)]) {
        const { status, json } = await backend.request('GET', `/api/queue/jobs/${job.id}/content`, { token });
        assert.deepEqual([status, json.error], [403, 'queue.private']);
    }
    const { json } = await backend.request('GET', `/v1/status/${job.request_id}`, { headers: { 'x-api-key': workspace.apiKey, 'x-workspace-id': workspace.id } });
    assert.deepEqual(json.response, { id: 'x' });
});

test('a huge password is a wrong one, without blocking the server', async () => {
    const started = performance.now();
    assert.equal((await login('x'.repeat(100_000))).status, 401);
    assert.ok(performance.now() - started < 2_000);
});

test('an address that is too long is not an error of the server', async () => {
    assert.equal((await post('login', { email: `${crypto.randomUUID().repeat(1_000)}@example.com`, password: PASSWORD })).status, 400);
});

test('a recovery code can be tried 5 times', async () => {
    await post('forgot-password', { email });
    const message = await backend.until(async () => (await backend.db.query("SELECT payload FROM email_queue WHERE payload->>'to' = $1", [email])).rows[0]);
    const otp = /\d{6}(?=<\/p>)/.exec(message.payload.body)?.[0];
    const reset = (code: unknown) => post('reset-password', { email, otp: code, newPassword: PASSWORD });
    for (let i = 0; i < 5; i++) assert.equal((await reset('000000')).status, 400);
    assert.equal((await reset(otp)).status, 400);
});

test('asking for a code gives the same answer for an account that does not exist', async () => {
    const [known, unknown] = [await post('forgot-password', { email }), await post('forgot-password', { email: 'nobody@example.com' })];
    assert.deepEqual([known.status, known.text], [unknown.status, unknown.text]);
});

test('users change their password and their profile', async () => {
    const { token } = (await login()).json;
    const change = (currentPassword: string) => post('change-password', { currentPassword, newPassword: 'Another-horse2!' }, { token });
    assert.equal((await change('wrong')).json.error, 'auth.invalid_current_password');
    const changed = await change(PASSWORD);
    assert.equal(changed.status, 200);
    assert.equal((await members(token)).status, 401);
    assert.equal((await login('Another-horse2!')).status, 200);

    const profile = (body: object) => backend.request('PUT', '/api/auth/profile', { token: changed.json.token, body });
    const { json } = await profile({ firstName: 'Ana', birthday: '1990-05-01', bio: '', tagline: 'Hi' });
    assert.equal(json.user.firstName, 'Ana');
    assert.equal(json.user.workspaceId, workspace.id);
    assert.match(json.user.birthday, /^1990-05-01/);
    assert.equal((await profile({ birthday: 'never' })).status, 400);
});

test('a blocked person and one removed from their last workspace hear different reasons', async () => {
    await backend.db.query("UPDATE users SET status = 'inactive' WHERE id = $1", [userId]);
    assert.equal((await login()).json.error, 'auth.account_inactive');
    await backend.db.query("UPDATE users SET status = 'suspended' WHERE id = $1", [userId]);
    assert.equal((await login()).json.error, 'auth.account_suspended');
});
