// The last step, with this version on the same database: nothing that the user had is lost.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { call, countMail, firstMail, OWNER, until } from '../test/thormail.ts';
import { type Installation, read, send, signIn, status } from './installation.ts';

const installation = read() as Installation;
const { manage } = await signIn();
const done = async (id: string) => (await status(installation, id)).status === 'success';

// The same API key and the same adapter, whose credentials the update converted.
const { api_key: apiKey } = await manage('GET', `/api/workspace/${installation.workspaceId}`);
assert.equal(apiKey, installation.apiKey);
const adapters = await manage('GET', '/api/workspace/config') as { identifier: string; is_active?: boolean; isActive?: boolean }[];
assert.ok(adapters.some(({ identifier }) => identifier === installation.adapter), JSON.stringify(adapters));

// Every message that waited in the database is sent once, and the one sent before is not sent again.
for (const { id } of installation.waiting) await until(`message ${id}`, () => done(id), 120_000);
await until('the scheduled message', () => done(installation.scheduled.id), 5 * 60_000);
// That nothing is sent twice can only be seen by waiting: longer than a worker needs to take a message again.
await sleep(10_000);
for (const { subject } of [...installation.waiting, installation.scheduled]) assert.equal(await countMail(subject), 1, subject);
// The old version sent it, so this one must not send it again.
assert.equal(await countMail(installation.sentBefore.subject), 0);
assert.equal((await status(installation, installation.sentBefore.id)).status, 'success', 'its history is kept');

// The template keeps its ID, the rule and the block list still apply, and the alerts keep their settings.
const fromTemplate = await send(installation, { to: 'template@example.com', templateId: installation.templateId, data: { name: 'Ana' } });
assert.equal(fromTemplate.status, 202, JSON.stringify(fromTemplate.json));
assert.equal((await firstMail('template@example.com')).Subject, 'Template for Ana');
const partner = await send(installation, { to: 'someone@partner.example', subject: 'Partner', body: '<p>Partner</p>' });
await until('the message of the rule', () => done(partner.json.id), 60_000);
assert.equal((await status(installation, partner.json.id)).provider_identifier, installation.adapter);
assert.equal((await send(installation, { to: 'blocked@example.com', subject: 'Blocked', body: 'x' })).json.code, 'suppression_list');
const alerts = await manage('GET', '/api/notifications/config');
assert.deepEqual([alerts.channels.webhook.enabled, alerts.triggers.no_workers.enabled], [true, true]);
// The days that the beta kept the messages were a setting of pg_partman, which the update moves to its own settings.
assert.equal((await manage('GET', '/api/retention')).retention, 120);

// The owner of the old version owns the installation, sees every workspace, and is in no list. The others keep what they could do.
const login = await call('POST', '/api/auth/login', { body: OWNER });
assert.deepEqual([login.json.user.isOwner, login.json.user.role], [true, null]);
const workspaces = await manage('GET', '/api/workspace') as { id: string }[];
assert.ok(workspaces.some(({ id }) => id === installation.branchId), JSON.stringify(workspaces));
const NEW_ROLE = { admin: 'manager', member: 'member' } as const;
for (const workspaceId of [installation.workspaceId, installation.branchId]) {
    const switched = await manage('POST', '/api/workspace/switch', { workspaceId });
    const inside = (method: string, path: string) => call(method, path, { headers: { authorization: `Bearer ${switched.token as string}` } });
    const roles = (await inside('GET', '/api/roles')).json as { id: string; preset: string }[];
    assert.deepEqual(roles.map(({ preset }) => preset), ['admin', 'manager', 'member']);
    const members = (await inside('GET', '/api/members')).json as { email: string; roleId: string }[];
    const expected = installation.people.filter(person => person.workspaceId === workspaceId)
        .map(({ email, role }) => [email, NEW_ROLE[role]]).sort();
    assert.deepEqual(members.map(({ email, roleId }) => [email, roles.find(({ id }) => id === roleId)?.preset]).sort(), expected, workspaceId);
}

// The address that the provider calls still exists.
const webhook = await call('POST', `/api/v1/webhooks/${installation.workspaceId}/${installation.adapter}/`, { body: {} });
assert.notEqual(webhook.status, 404, JSON.stringify(webhook.json));

console.log('The update kept everything');
