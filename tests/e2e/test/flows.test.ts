import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { before, test } from 'node:test';
import { call, callInTurn, createWorkspace, firstMail, inbox, install, ownAddress, SMTP, SMTP_ADAPTER, type TestWorkspace, until, withOwnRegistry } from './thormail.ts';

/** Complete flows of the people who manage ThorMail, with the requests that the dashboard makes. */

/** Its provider does not answer the first time. */
const SLOW_ADAPTER = `
const seen = new Set();
export default class {
    static getMetadata() { return { name: 'Slow', description: 'A provider that does not answer the first time' }; }
    static getConfigSchema() { return []; }
    async validateConfig() { return { success: true }; }
    async sendMail({ to }) {
        if (!seen.has(to)) {
            seen.add(to);
            await new Promise(resolve => setTimeout(resolve, 20_000));
        }
        return { success: true, id: crypto.randomUUID() };
    }
}`;

let smtp: string;
let shop: TestWorkspace;

before(async () => {
    smtp = await install(SMTP_ADAPTER.name, SMTP_ADAPTER.version);
    shop = await createWorkspace('Flows');
    await shop.connect(smtp, SMTP);
});

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const jobOf = async (workspace: TestWorkspace, to: string) =>
    (await workspace.manage('GET', `/api/queue/jobs?search=${encodeURIComponent(to)}`)).jobs[0] as { id: string; status: string };

const configuredIn = async (workspace: TestWorkspace) =>
    (await workspace.manage('GET', '/api/workspace/config') as { identifier: string; isConfigured: boolean }[]).filter(({ isConfigured }) => isConfigured).map(({ identifier }) => identifier);

const signIn = (email: string, password: string) => callInTurn('login', { email, password });

/** The code of an authenticator app (RFC 6238). */
function codeOf(secret: string, time: number): string {
    const bits = [...secret].map(letter => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(time / 30_000)));
    const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2)))).update(counter).digest();
    return String((hash.readUInt32BE(hash.at(-1)! & 0x0f) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Adds a person with the role, who creates a password with the code of the email. */
async function addPerson(workspace: TestWorkspace, email: string, roleId: string, password: string): Promise<string> {
    await shop.manage('PUT', '/api/settings/global', { transactional_workspace_id: shop.id });
    await workspace.manage('POST', '/api/members', { email, roleId });
    await callInTurn('forgot-password', { email });
    const code = await until(`the code of ${email}`, async () => (await inbox(email)).map(({ HTML }) => />\s*(\d{6})\s*</.exec(HTML)?.[1]).find(Boolean));
    assert.equal((await callInTurn('reset-password', { email, otp: code, newPassword: password })).status, 200);
    const { status, json } = await signIn(email, password);
    assert.equal(status, 200);
    return json.token as string;
}

test('a message fails, a person finds why, repairs the provider and sends it again', async () => {
    const workspace = await createWorkspace('Repair');
    const to = 'repair@example.com';
    // The server refuses the address, so it is a final failure.
    await workspace.connect(smtp, { ...SMTP, fromEmail: 'not an address' });
    const { json } = await workspace.send({ to, subject: 'Invoice 7', body: '<p>Total: 10</p>' });
    assert.equal((await workspace.result(json.id)).status, 'failed');

    const job = await jobOf(workspace, to);
    assert.equal(job.status, 'failed');
    // The workers write the history in groups, a moment after the result.
    await until('the reason in the history', async () =>
        (await workspace.manage('GET', `/api/queue/jobs/${job.id}/logs`) as { status: string; error: string | null }[]).some(({ status, error }) => status === 'failed_final' && error));
    assert.equal((await workspace.manage('GET', `/api/queue/jobs/${job.id}/content`)).body, '<p>Total: 10</p>');
    await until('the problem in the home', async () => (await workspace.manage('GET', '/api/stats/problems')).stats.failures === 1);

    await workspace.connect(smtp, SMTP);
    await workspace.manage('POST', '/api/workspace/config/reset-health', { identifier: smtp });
    await workspace.manage('POST', `/api/queue/jobs/${job.id}/retry`);
    assert.equal((await workspace.result(json.id)).status, 'success');
    assert.equal((await firstMail(to)).Subject, 'Invoice 7');
    const logs = await until('the end in the history of the home', async () => {
        const found = (await workspace.manage('GET', '/api/stats/worker-logs?limit=100')).logs as { status: string }[];
        return found[0]?.status === 'success' ? found : undefined;
    });
    assert.ok(logs.some(({ status }) => status === 'failed_final'));
});

test('the numbers of the home count what was sent', async () => {
    const workspace = await createWorkspace('Numbers');
    await workspace.connect(smtp, SMTP);
    const { json } = await workspace.sendBatch({ subject: 'Count', emails: [{ to: 'n1@example.com' }, { to: 'n2@example.com' }, { to: 'n3@example.com' }] });
    for (const id of json.ids) await workspace.result(id);
    const sum = (value: unknown): number => typeof value === 'object' && value !== null ? Object.values(value).reduce((total: number, item) => total + sum(item), 0) : typeof value === 'number' ? value : 0;
    for (const report of ['today', 'workload', 'health', 'capacity', 'hours', 'trends', 'providers/summary']) {
        await until(`the messages in ${report}`, async () => sum((await workspace.manage('GET', `/api/stats/${report}`)).stats) >= 3);
    }
    assert.equal((await workspace.manage('GET', '/api/stats/recent-activity')).stats.length, 3);
});

test('a message that a worker does not finish is taken from it and sent', () => withOwnRegistry({ 'thormail-adapter-slow': SLOW_ADAPTER, express: '' }, async registry => {
    assert.deepEqual(await shop.manage('POST', '/api/settings/test-npm', { npm_registry: registry }), { success: true });
    assert.equal((await shop.manage('POST', '/api/settings/test-npm', { npm_registry: 'http://127.0.0.1:1' })).success, false);
    assert.deepEqual((await shop.manage('GET', '/api/modules/search?q=slow')).results.map(({ name }: { name: string }) => name), ['thormail-adapter-slow']);
    assert.equal((await shop.manage('GET', '/api/modules/details/thormail-adapter-slow')).module.installed, false);

    const slow = await install('thormail-adapter-slow', '1.0.0');
    const workspace = await createWorkspace('Slow');
    await workspace.connect(slow, {});
    const { json } = await workspace.send({ to: 'slow@example.com', subject: 'Slow' });
    const job = await until('a message in process', async () => {
        const found = await jobOf(workspace, 'slow@example.com');
        return found.status === 'processing' ? found : undefined;
    });
    await workspace.manage('POST', `/api/queue/jobs/${job.id}/release`);
    assert.equal((await workspace.result(json.id)).status, 'success');

    await shop.manage('DELETE', '/api/modules/uninstall/thormail-adapter-slow');
    assert.deepEqual(await configuredIn(workspace), [], 'its configurations leave with it');
}));

test('the rules are tried, ordered, changed and deleted, and each change decides the next message', async () => {
    const workspace = await createWorkspace('Order of rules');
    const second = `${smtp}_2`;
    await workspace.connect(smtp, { ...SMTP, fromEmail: 'first@example.com' });
    await workspace.connect(second, { ...SMTP, fromEmail: 'second@example.com' });
    const condition = { field_path: 'subject', match_type: 'regex', match_value: '^Invoice \\d+$' };
    const tried = async (subject: string) => (await workspace.manage('POST', '/api/adapter-rules/test', { ...condition, sample_payload: { subject } })).matches;
    assert.deepEqual([await tried('Invoice 12'), await tried('Invoice x')], [true, false]);

    const create = async (name: string, adapter: string) =>
        (await workspace.manage('POST', '/api/adapter-rules', { name, ...condition, adapters: [{ adapter, priority: 1 }] })).id as string;
    const [one, two] = [await create('One', smtp), await create('Two', second)];
    let number = 0;
    const senderOf = async () => {
        const to = `rule${++number}@example.com`;
        await workspace.send({ to, subject: `Invoice ${number}` });
        return (await firstMail(to)).From.Address;
    };
    // The backend keeps the rules in memory until PostgreSQL says that they changed.
    const decides = (address: string) => until(`the messages from ${address}`, async () => await senderOf() === address);

    await workspace.manage('PUT', '/api/adapter-rules/order', { ids: [two, one] });
    await decides('second@example.com');
    await workspace.manage('PUT', `/api/adapter-rules/${two}`, { is_active: false });
    assert.equal((await workspace.manage('GET', `/api/adapter-rules/${two}`)).is_active, false);
    await decides('first@example.com');
    await workspace.manage('DELETE', `/api/adapter-rules/${two}`);
    assert.deepEqual((await workspace.manage('GET', '/api/adapter-rules')).rules.map(({ id }: { id: string }) => id), [one]);
});

test('a template is listed, read and deleted, and then nobody can send with it', async () => {
    const { id } = await shop.manage('POST', '/api/templates', { name: 'Short life', subject: 'Hi', content_html: '<p>Hi</p>' });
    assert.ok((await shop.manage('GET', '/api/templates')).some((template: { id: number }) => template.id === id));
    assert.equal((await shop.manage('GET', `/api/templates/${id}`)).content_html, '<p>Hi</p>');
    await shop.manage('DELETE', `/api/templates/${id}`);
    await until('the template to leave', async () => (await shop.send({ to: 'gone@example.com', templateId: id })).status === 404);
});

test('a key that somebody saw is replaced, and a workspace is renamed, emptied and deleted', async () => {
    const workspace = await createWorkspace('Old name');
    await workspace.connect(smtp, SMTP);
    const message = { to: 'key@example.com', subject: 'Key', scheduledAt: tomorrow() };
    assert.equal((await workspace.send(message)).status, 202);
    const { apiKey } = await workspace.manage('POST', `/api/workspace/${workspace.id}/regenerate-key`);
    await until('the old key to stop', async () => (await workspace.send(message)).status === 401);
    assert.equal((await workspace.send(message, { 'x-api-key': apiKey })).status, 202);

    await workspace.manage('PUT', `/api/workspace/${workspace.id}`, { name: 'New name' });
    assert.ok((await shop.manage('GET', '/api/workspace')).some(({ name }: { name: string }) => name === 'New name'));
    assert.deepEqual(await configuredIn(workspace), [smtp]);
    await workspace.manage('DELETE', '/api/workspace/config', { identifier: smtp });
    assert.deepEqual(await configuredIn(workspace), []);
    await shop.manage('DELETE', `/api/workspace/${workspace.id}`);
    await until('the key of the deleted workspace to stop', async () => (await workspace.send(message, { 'x-api-key': apiKey })).status === 401);
});

test('a person only does what the role allows, and the changes of the role apply at once', async () => {
    const workspace = await createWorkspace('Team');
    const { id: roleId } = await workspace.manage('POST', '/api/roles', { name: 'Support', permissions: ['queue.view'] });
    const email = 'support@example.com';
    const token = await addPerson(workspace, email, roleId, 'Support-Passw0rd!');
    const ask = async (path: string) => (await call('GET', path, { headers: bearer(token) })).status;
    assert.deepEqual([await ask('/api/queue/jobs'), await ask('/api/templates')], [200, 403]);

    await workspace.manage('PUT', `/api/roles/${roleId}`, { name: 'Support', permissions: ['queue.view', 'templates.view'] });
    assert.equal(await ask('/api/templates'), 200);

    const { id: userId } = (await workspace.manage('GET', '/api/members')).find((member: { email: string }) => member.email === email);
    assert.equal((await workspace.manage('GET', `/api/members/${userId}`)).email, email);
    await workspace.manage('PUT', `/api/members/${userId}`, { status: 'suspended' });
    assert.notEqual(await ask('/api/queue/jobs'), 200, 'the open session stops too');
    await workspace.manage('PUT', `/api/members/${userId}`, { status: 'active' });
    await workspace.manage('DELETE', `/api/members/${userId}`);
    await workspace.manage('DELETE', `/api/roles/${roleId}`);
    assert.notEqual(await ask('/api/queue/jobs'), 200);
});

test('a person protects the account with the second step, loses the phone and enters again', async () => {
    const email = 'careful@example.com';
    const [first, password] = ['Careful-Passw0rd!', 'Another-Passw0rd!'];
    const roles = await shop.manage('GET', '/api/roles') as { id: string; preset: string | null }[];
    const opened = await addPerson(shop, email, roles.find(({ preset }) => preset === 'member')!.id, first);
    const as = async (token: string, method: string, path: string, body?: object) => call(method, `/api/auth/${path}`, { body, headers: bearer(token) });

    assert.equal((await as(opened, 'PUT', 'profile', { firstName: 'Careful' })).json.user.firstName, 'Careful');
    const { json: { token: changed } } = await as(opened, 'POST', 'change-password', { currentPassword: first, newPassword: password });
    assert.equal((await as(opened, 'GET', 'me')).status, 401, 'the sessions with the old password end');
    const { json: { token } } = await as(changed, 'POST', 'renew');

    const { json: { secret } } = await as(token, 'POST', 'two-step/start', { password });
    const now = Date.now();
    assert.equal((await as(token, 'POST', 'two-step/on', { code: codeOf(secret, now) })).status, 200);
    const { json: { recoveryCodes } } = await as(token, 'POST', 'recovery-codes', { password });
    assert.equal((await as(token, 'GET', 'sign-in-methods')).json.twoStep.isOn, true);

    const { json: { ticket, token: none } } = await signIn(email, password);
    assert.equal(none, undefined, 'the password is not enough');
    const secondStep = (code: string) => call('POST', '/api/auth/login/second-step', { body: { ticket, code } });
    assert.equal((await secondStep('000000x')).status, 401);
    // Each code works once, and this one is already used: the app shows the next one.
    assert.equal((await secondStep(codeOf(secret, now))).status, 401);
    assert.equal((await secondStep(codeOf(secret, now + 30_000))).status, 200);
    const { json: { token: recovered } } = await secondStep(recoveryCodes[0]);
    assert.equal((await secondStep(recoveryCodes[0])).status, 401, 'a recovery code works once');

    const { json: { token: last } } = await as(recovered, 'POST', 'sessions/end-others');
    assert.deepEqual([(await as(token, 'GET', 'me')).status, (await as(last, 'GET', 'me')).status], [401, 200]);
    assert.equal((await as(last, 'POST', 'two-step/off', { password })).status, 200);
    assert.ok((await signIn(email, password)).json.token);
});

test('an owner helps a person who lost the phone and the recovery codes', async () => {
    const email = 'lost@example.com';
    const password = 'Lost-Passw0rd!';
    const roles = await shop.manage('GET', '/api/roles') as { id: string; preset: string | null }[];
    const token = await addPerson(shop, email, roles.find(({ preset }) => preset === 'member')!.id, password);
    const { json: { secret } } = await call('POST', '/api/auth/two-step/start', { body: { password }, headers: bearer(token) });
    await call('POST', '/api/auth/two-step/on', { body: { code: codeOf(secret, Date.now()) }, headers: bearer(token) });
    assert.equal((await signIn(email, password)).json.twoStep, true);
    const { id } = (await shop.manage('GET', '/api/members')).find((member: { email: string }) => member.email === email);
    await shop.manage('DELETE', `/api/members/${id}/sign-in-methods`);
    assert.ok((await signIn(email, password)).json.token);
});

test('an alert channel is tried before it is saved, and its address is not shown again', async () => {
    const received: string[] = [];
    const server = createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk as Buffer);
        received.push(Buffer.concat(chunks).toString());
        response.end();
    }).listen(0, '0.0.0.0');
    await once(server, 'listening');
    try {
        const url = `http://${ownAddress()}:${(server.address() as AddressInfo).port}/secret`;
        await shop.manage('POST', '/api/notifications/test', { channel: 'webhook', config: { url } });
        assert.match(received[0] ?? '', /"source":"ThorMail"/);
        await shop.manage('PUT', '/api/notifications/config', { channels: { webhook: { enabled: true, url } } });
        const saved = await shop.manage('GET', '/api/notifications/config');
        assert.equal(saved.channels.webhook.enabled, true);
        assert.doesNotMatch(JSON.stringify(saved), /secret/);
        await shop.manage('POST', '/api/notifications/test', { channel: 'webhook', config: saved.channels.webhook });
        assert.equal(received.length, 2, 'the saved address is used without showing it');
    } finally {
        await shop.manage('PUT', '/api/notifications/config', { channels: { webhook: { enabled: false, url: '' } } });
        server.close();
    }
});

test('the owner chooses how long the messages are kept, and sees who is blocked', async () => {
    const { retention } = await shop.manage('GET', '/api/retention');
    await shop.manage('PUT', '/api/retention', { retention: 45 });
    assert.equal((await shop.manage('GET', '/api/retention')).retention, 45);
    await shop.manage('PUT', '/api/retention', { retention });

    const { totalCount } = await shop.manage('GET', '/api/suppression/stats');
    const identifier = 'counted@example.com';
    await shop.manage('POST', '/api/suppression', { identifier });
    assert.equal((await shop.manage('POST', '/api/suppression/check', { identifier })).suppressed, true);
    assert.equal((await shop.manage('GET', '/api/suppression/stats')).totalCount, totalCount + 1);
    await shop.manage('DELETE', '/api/suppression', { identifier });
});
