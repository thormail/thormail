import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { codeAt, stepAt } from '../../src/sign-in/totp.ts';
import { createAuthenticator } from './authenticator.ts';
import { startBackend, type Workspace } from './helpers.ts';

const DASHBOARD_URL = 'https://mail.example.com';
const PASSWORD = 'Correct-horse1!';
let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let email: string;
let userId: string;

before(async () => {
    backend = await startBackend({ DASHBOARD_URL });
    workspace = await backend.createWorkspace();
});
after(() => backend?.stop());
beforeEach(async () => {
    email = `${randomUUID()}@example.com`;
    const { rows: [user] } = await backend.db.query<{ id: string }>(
        'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id', [email, await bcrypt.hash(PASSWORD, 4)]
    );
    userId = user!.id;
    await backend.addMember(workspace, userId, 'member');
    await backend.db.query('DELETE FROM attempt_counters');
});

let address = 0;
const call = (method: string, path: string, { token, body }: { token?: string; body?: object } = {}) =>
    backend.request(method, `/api/auth/${path}`, { token, body, headers: { 'x-forwarded-for': `10.1.0.${address++ % 250}` } });
const login = async () => (await call('POST', 'login', { body: { email, password: PASSWORD } })).json;
const isOpen = async (token: string) => (await backend.request('GET', '/api/auth/me', { token })).status === 200;

/** Turns on the second step and returns its secret and recovery codes. */
async function turnOnTwoStep(token: string) {
    assert.equal((await call('POST', 'two-step/start', { token })).json.error, 'auth.invalid_current_password', 'a stolen session cannot take the account');
    const { json: started } = await call('POST', 'two-step/start', { token, body: { password: PASSWORD } });
    assert.match(started.uri, /^otpauth:\/\/totp\//);
    assert.equal((await call('POST', 'two-step/on', { token, body: { code: '000000' } })).json.error, 'two_step.wrong_code');
    const { json } = await call('POST', 'two-step/on', { token, body: { code: codeAt(started.secret, stepAt(Date.now())) } });
    return { secret: started.secret as string, codes: json.recoveryCodes as string[] };
}

test('with the second step on, the password alone opens no session, and each code works once', async () => {
    const { token } = await login();
    const { secret, codes } = await turnOnTwoStep(token);
    assert.equal(codes.length, 10);
    const stored = (await backend.db.query('SELECT two_step_secret_enc FROM users WHERE id = $1', [userId])).rows[0].two_step_secret_enc as string;
    assert.ok(!stored.includes(secret), 'the secret is saved encrypted');

    const first = await login();
    assert.deepEqual([first.twoStep, first.token], [true, undefined]);
    assert.equal(await isOpen(first.ticket), false, 'the ticket is not a session');
    const second = (code: string, ticket = first.ticket as string) => call('POST', 'login/second-step', { body: { ticket, code } });
    assert.equal((await second('123456')).json.error, 'two_step.wrong_code');

    // The code of the next step, so the one that turned it on is not reused.
    const code = codeAt(secret, stepAt(Date.now()) + 1);
    const opened = await second(code);
    assert.equal(opened.status, 200);
    assert.ok(await isOpen(opened.json.token));
    assert.equal((await second(code, (await login()).ticket)).json.error, 'two_step.wrong_code', 'a code that somebody saw is not used again');

    const recovered = await second(codes[0]!.toLowerCase(), (await login()).ticket);
    assert.equal(recovered.status, 200, 'a recovery code, whatever the case');
    assert.equal((await second(codes[0]!, (await login()).ticket)).json.error, 'two_step.wrong_code', 'only once');
    assert.equal((await call('GET', 'sign-in-methods', { token: recovered.json.token })).json.twoStep.recoveryCodesLeft, 9);
    assert.equal((await second(code, 'not-a-ticket')).status, 401);
});

test('a few wrong codes lock the second step for a while', async () => {
    const { token } = await login();
    await turnOnTwoStep(token);
    const { ticket } = await login();
    const statuses = [];
    for (let attempt = 0; attempt < 6; attempt++) statuses.push((await call('POST', 'login/second-step', { body: { ticket, code: '111111' } })).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
});

test('turning the second step off and new recovery codes need the password', async () => {
    const { token } = await login();
    const { codes } = await turnOnTwoStep(token);
    assert.equal((await call('POST', 'recovery-codes', { token, body: { password: 'wrong' } })).json.error, 'auth.invalid_current_password');
    const { json } = await call('POST', 'recovery-codes', { token, body: { password: PASSWORD } });
    assert.equal(json.recoveryCodes.length, 10);
    assert.notDeepEqual(json.recoveryCodes, codes);
    assert.equal((await call('POST', 'two-step/off', { token, body: { password: 'wrong' } })).status, 400);
    assert.equal((await call('POST', 'two-step/off', { token, body: { password: PASSWORD } })).status, 200);
    assert.ok((await login()).token, 'the password is enough again');
});

test('a passkey signs in without the password, once per challenge, and only for its own address', async () => {
    assert.deepEqual((await call('GET', 'login/methods')).json, { passkeys: true });
    const { token } = await login();
    const device = createAuthenticator(DASHBOARD_URL);
    assert.equal((await call('POST', 'passkeys/options', { token })).json.error, 'auth.invalid_current_password', 'a stolen session cannot add a passkey');
    const { json: creating } = await call('POST', 'passkeys/options', { token, body: { password: PASSWORD } });
    assert.equal(creating.options.rp.id, 'mail.example.com');
    const saved = await call('POST', 'passkeys', { token, body: { challengeId: creating.challengeId, response: device.register(creating.options), name: 'Laptop' } });
    assert.equal(saved.status, 201, saved.text);
    const [passkey] = (await call('GET', 'sign-in-methods', { token })).json.passkeys;
    assert.equal(passkey.name, 'Laptop');

    const { json: signing } = await call('POST', 'login/passkey/options');
    const answer = device.signIn(signing.options, userId);
    const opened = await call('POST', 'login/passkey', { body: { challengeId: signing.challengeId, response: answer } });
    assert.equal(opened.status, 200, opened.text);
    assert.equal(opened.json.user.email, email);
    assert.equal((await call('POST', 'login/passkey', { body: { challengeId: signing.challengeId, response: answer } })).json.error, 'passkeys.expired', 'an answer works once');

    const elsewhere = createAuthenticator('https://evil.example.com');
    const { json: phishing } = await call('POST', 'login/passkey/options');
    const fake = { ...elsewhere.signIn(phishing.options, userId), id: device.credentialId, rawId: device.credentialId };
    assert.equal((await call('POST', 'login/passkey', { body: { challengeId: phishing.challengeId, response: fake } })).json.error, 'passkeys.not_valid');

    assert.equal((await call('DELETE', `passkeys/${passkey.id}`, { token })).status, 400, 'nor remove one');
    assert.equal((await call('DELETE', `passkeys/${passkey.id}`, { token, body: { password: PASSWORD } })).status, 200);
    const { json: again } = await call('POST', 'login/passkey/options');
    assert.equal((await call('POST', 'login/passkey', { body: { challengeId: again.challengeId, response: device.signIn(again.options, userId) } })).json.error, 'passkeys.not_valid');
});

test('ending the other sessions closes them at once, and this device keeps a new one', async () => {
    const [old, current] = [(await login()).token, (await login()).token];
    const { json } = await call('POST', 'sessions/end-others', { token: current });
    assert.deepEqual([await isOpen(old), await isOpen(current), await isOpen(json.token)], [false, false, true]);
});

test('the owner removes the sign-in methods of somebody who lost them', async () => {
    const { token } = await login();
    await turnOnTwoStep(token);
    const reset = (as: string) => backend.request('DELETE', `/api/members/${userId}/sign-in-methods`, { token: as });
    assert.equal((await reset(await backend.createUser(workspace, 'admin'))).status, 403);
    assert.equal((await reset(await backend.createOwnerToken(workspace))).status, 200);
    assert.equal(await isOpen(token), false, 'the sessions of whoever used the account end');
    assert.ok((await login()).token);
});

test('a passkey needs the fingerprint, face or PIN of the device, and a suspended person cannot use it', async () => {
    const { token } = await login();
    const device = createAuthenticator(DASHBOARD_URL);
    const { json: creating } = await call('POST', 'passkeys/options', { token, body: { password: PASSWORD } });
    assert.equal(creating.options.authenticatorSelection.userVerification, 'required');
    await call('POST', 'passkeys', { token, body: { challengeId: creating.challengeId, response: device.register(creating.options), name: 'Key' } });

    const { json: signing } = await call('POST', 'login/passkey/options');
    const answer = device.signIn(signing.options, userId);
    // The same answer without the flag of a verified user: somebody who only holds the device.
    const data = Buffer.from(answer.response.authenticatorData, 'base64url');
    data[32] = 0x01;
    const unverified = { ...answer, response: { ...answer.response, authenticatorData: data.toString('base64url') } };
    assert.equal((await call('POST', 'login/passkey', { body: { challengeId: signing.challengeId, response: unverified } })).json.error, 'passkeys.not_valid');

    await backend.db.query("UPDATE users SET status = 'suspended' WHERE id = $1", [userId]);
    const { json: again } = await call('POST', 'login/passkey/options');
    assert.equal((await call('POST', 'login/passkey', { body: { challengeId: again.challengeId, response: device.signIn(again.options, userId) } })).json.error, 'auth.account_suspended');
});

test('a wrong password locks these changes for a while, from any address', async () => {
    const { token } = await login();
    const statuses = [];
    for (let attempt = 0; attempt < 6; attempt++) statuses.push((await call('POST', 'two-step/start', { token, body: { password: 'wrong' } })).status);
    assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});

test('a ticket ends when the password changes, and a recovery by email removes the passkeys', async () => {
    const { token } = await login();
    await turnOnTwoStep(token);
    const { ticket } = await login();
    await backend.db.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [userId]);
    assert.equal((await call('POST', 'login/second-step', { body: { ticket, code: '000000' } })).json.error, 'two_step.wrong_code', 'the code is checked first');

    await backend.db.query("INSERT INTO passkeys (user_id, credential_id, public_key, name) VALUES ($1, 'x', '\\x00', 'Theirs')", [userId]);
    await backend.db.query(
        "INSERT INTO app_settings (key, value) VALUES ('transactional_workspace_id', $1) ON CONFLICT (key) DO UPDATE SET value = $1", [JSON.stringify(workspace.id)]
    );
    await call('POST', 'forgot-password', { body: { email } });
    const message = await backend.until(async () => (await backend.db.query("SELECT payload FROM email_queue WHERE payload->>'to' = $1", [email])).rows[0]);
    const otp = /\d{6}(?=<\/p>)/.exec(message.payload.body)?.[0];
    assert.equal((await call('POST', 'reset-password', { body: { email, otp, newPassword: 'Another-horse2!' } })).status, 200);
    assert.equal((await backend.db.query('SELECT 1 FROM passkeys WHERE user_id = $1', [userId])).rowCount, 0);
});
