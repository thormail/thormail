import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { call, createWorkspace, firstMail, inbox, install, OWNER, review, SMTP, SMTP_ADAPTER, type TestWorkspace, until } from './thormail.ts';

let smtp: string;
let shop: TestWorkspace;

before(async () => {
    smtp = await install(SMTP_ADAPTER.name, SMTP_ADAPTER.version);
    shop = await createWorkspace('Shop');
    await shop.connect(smtp, SMTP);
});

test('the published SMTP adapter is reviewed as one of the project, from its npm provenance', async () => {
    const publisher = (await review(SMTP_ADAPTER.name, SMTP_ADAPTER.version)).find(({ name }) => name === 'Publisher');
    assert.equal(publisher?.status, 'pass', JSON.stringify(publisher));
});

test('a new user connects a provider, tries it and sends the first message', async () => {
    assert.equal((await shop.manage('POST', '/api/workspace/config/test', { identifier: smtp })).success, true);
    const { status, json } = await shop.send({ to: 'ana@example.com', subject: 'Hello, {{name}}', body: '<p>Order {{order.id}}</p>', data: { name: 'Ana', order: { id: 7 } } });
    assert.equal(status, 202);
    assert.equal((await shop.result(json.id)).status, 'success');
    const mail = await firstMail('ana@example.com');
    assert.deepEqual([mail.Subject, mail.From.Address, mail.HTML.trim()], ['Hello, Ana', 'shop@example.com', '<p>Order 7</p>']);
});

test('an application that lost the answer asks again, and the person gets one message', async () => {
    const message = { to: 'once@example.com', subject: 'Once' };
    const key = { 'x-idempotency-key': 'order-1' };
    const first = await shop.send(message, key);
    const again = await shop.send(message, key);
    assert.deepEqual([first.status, again.status, again.json.id], [202, 409, first.json.id]);
    await shop.result(first.json.id);
    assert.equal((await inbox('once@example.com')).length, 1);
});

test('a newsletter uses a template and the data of each person', async () => {
    const template = await shop.manage('POST', '/api/templates', {
        name: 'News', subject: 'News for {{name}}', content_html: '<ul>{{#each items}}<li>{{@item}}</li>{{/each}}</ul>'
    });
    const { status, json } = await shop.sendBatch({
        templateId: template.id, data: { name: 'you', items: ['a', 'b'] },
        emails: [{ to: 'one@example.com' }, { to: 'two@example.com', data: { name: 'Two', items: ['c'] } }]
    });
    assert.deepEqual([status, json.count], [202, 2]);
    const [one, two] = await Promise.all([firstMail('one@example.com'), firstMail('two@example.com')]);
    assert.deepEqual([one.Subject, one.HTML.trim()], ['News for you', '<ul><li>a</li><li>b</li></ul>']);
    assert.deepEqual([two.Subject, two.HTML.trim()], ['News for Two', '<ul><li>c</li></ul>']);
});

test('a template fills its subject, values, conditions and lists, its changes apply to the next messages, and it belongs to its workspace', async () => {
    const template = await shop.manage('POST', '/api/templates', {
        name: 'Order', subject: 'Order {{order.id}} for {{name}}',
        content_html: '<p>{{#if vip}}Thanks, VIP.{{/if}}{{#each order.items}}<i>{{name}} x{{qty}}</i>{{/each}}</p>'
    });
    const data = { name: 'Ana', vip: true, order: { id: 1042, items: [{ name: 'Tea', qty: 2 }, { name: 'Cup', qty: 1 }] } };
    const later = await shop.send({ to: 'order@example.com', templateId: template.id, data, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    const listed = await shop.manage('GET', '/api/queue/jobs?search=order%40example.com');
    assert.equal(listed.jobs[0].subject, 'Order 1042 for Ana', 'a message for later shows its subject filled in');
    await shop.manage('POST', `/api/queue/jobs/${listed.jobs[0].id}/discard`);
    assert.equal((await shop.status(later.json.id)).status, 'discarded');

    await shop.send({ to: 'order@example.com', templateId: template.id, data });
    const first = await firstMail('order@example.com');
    assert.deepEqual([first.Subject, first.HTML.trim()], ['Order 1042 for Ana', '<p>Thanks, VIP.<i>Tea x2</i><i>Cup x1</i></p>']);

    await shop.manage('PUT', `/api/templates/${template.id}`, { subject: 'Changed {{name}}' });
    await shop.send({ to: 'changed@example.com', templateId: template.id, data: { name: 'Ana' }, subject: 'Own subject' });
    assert.equal((await firstMail('changed@example.com')).Subject, 'Own subject', 'a subject of the request wins');
    await shop.send({ to: 'changed2@example.com', templateId: template.id, data: { name: 'Bea' } });
    assert.equal((await firstMail('changed2@example.com')).Subject, 'Changed Bea');

    const other = await createWorkspace('Other shop');
    assert.equal((await other.send({ to: 'x@example.com', templateId: template.id })).status, 404, 'a template of a workspace is only for it');
    await shop.manage('PUT', `/api/templates/${template.id}`, { is_active: false });
    assert.equal((await shop.send({ to: 'off@example.com', templateId: template.id })).status, 404, 'a template that is off sends nothing');
});

test('when a provider is down, the messages go out with the other one', async () => {
    const workspace = await createWorkspace('Two providers');
    await workspace.connect(smtp, { ...SMTP, port: '1', fromEmail: 'down@example.com' }, { priority: 100 });
    await workspace.connect(`${smtp}_2`, { ...SMTP, fromEmail: 'second@example.com' }, { priority: 1 });
    const { json } = await workspace.send({ to: 'failover@example.com', subject: 'It arrives' });
    const { status, provider_identifier: adapter } = await workspace.result(json.id);
    assert.deepEqual([status, adapter], ['success', `${smtp}_2`]);
    assert.equal((await firstMail('failover@example.com')).From.Address, 'second@example.com');
});

test('a rule sends the messages of a domain with its own provider', async () => {
    const workspace = await createWorkspace('Rules');
    await workspace.connect(smtp, { ...SMTP, fromEmail: 'general@example.com' }, { priority: 100 });
    await workspace.connect(`${smtp}_2`, { ...SMTP, fromEmail: 'vip@example.com' }, { priority: 1 });
    await workspace.manage('POST', '/api/adapter-rules', {
        name: 'VIP', field_path: 'to', match_type: 'domain', match_value: 'vip.example', adapters: [{ adapter: `${smtp}_2`, priority: 1 }]
    });
    for (const to of ['a@vip.example', 'a@normal.example']) assert.equal((await workspace.send({ to, subject: 'Rules' })).status, 202);
    assert.equal((await firstMail('a@vip.example')).From.Address, 'vip@example.com');
    assert.equal((await firstMail('a@normal.example')).From.Address, 'general@example.com');
});

test('a message for later waits, and can be cancelled', async () => {
    const { json } = await shop.send({ to: 'later@example.com', subject: 'Later', scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    const soon = await shop.send({ to: 'soon@example.com', subject: 'Soon', scheduledAt: new Date(Date.now() + 3_000).toISOString() });
    assert.equal((await shop.result(soon.json.id)).status, 'success');
    assert.equal((await shop.status(json.id)).status, 'pending', 'one that was asked for later goes out before');
    await shop.manage('POST', '/api/queue/clear');
    assert.equal((await shop.status(json.id)).status, 'discarded');
    assert.equal((await inbox('later@example.com')).length, 0);
});

test('a blocked address gets nothing until it is taken off the list', async () => {
    const message = { to: 'Blocked@example.com', subject: 'Hello' };
    await shop.manage('POST', '/api/suppression', { identifier: 'blocked@example.com' });
    const refused = await shop.send(message);
    assert.deepEqual([refused.status, refused.json.code], [403, 'suppression_list']);
    await shop.manage('DELETE', '/api/suppression', { identifier: 'blocked@example.com' });
    assert.equal((await shop.send(message)).status, 202);
});

test('a new person gets an invitation, creates a password with a code and enters', async () => {
    await shop.manage('PUT', '/api/settings/global', { transactional_workspace_id: shop.id });
    const email = 'new.person@example.com';
    const roles = await shop.manage('GET', '/api/roles') as { id: string; preset: string | null }[];
    const member = roles.find(({ preset }) => preset === 'member')!;
    await shop.manage('POST', '/api/members', { email, roleId: member.id });
    await firstMail(email);
    await call('POST', '/api/auth/forgot-password', { body: { email } });
    const code = await until('the code of the password', async () =>
        (await inbox(email)).map(({ HTML }) => />\s*(\d{6})\s*</.exec(HTML)?.[1]).find(Boolean));
    const password = 'A-new-Passw0rd!';
    assert.equal((await call('POST', '/api/auth/reset-password', { body: { email, otp: code, newPassword: password } })).status, 200);
    const { status, json } = await call('POST', '/api/auth/login', { body: { email, password } });
    assert.deepEqual([status, json.user.role?.preset, json.user.isOwner], [200, 'member', false]);
});

test('the dashboard is served with the address of the API and its protections', async () => {
    const response = await fetch(process.env.DASHBOARD_URL ?? 'http://app-dashboard:3000/queue');
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /"apiBase":"http:\/\/app-backend:4000"/);
    assert.match(html, /Content-Security-Policy/);
    assert.doesNotMatch(html, new RegExp(OWNER.password));
});
