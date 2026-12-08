import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { Providers, type ReceivedRequest } from './providers.ts';
import { call, createWorkspace, firstMail, install, SMTP, type TestWorkspace, until } from './thormail.ts';

/**
 * The versions under test are the devDependencies of this package, so Dependabot proposes each new version of an
 * adapter and the whole suite tries it before it is accepted.
 */
const { devDependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { devDependencies: Record<string, string> };
function versionOf(name: string): string {
    const version = devDependencies[`thormail-adapter-${name}`];
    if (!version || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`thormail-adapter-${name} needs an exact version in tests/e2e/package.json`);
    return version;
}

const providers = new Providers();
before(() => providers.start());
after(() => providers.stop());

const WEBHOOK_SECRET = Buffer.from('a secret of the tests').toString('base64');

interface PublishedAdapter {
    name: string;
    type?: string;
    to?: string;
    config: Record<string, unknown>;
    /** The invented provider. SMTP has Mailpit. */
    host?: string;
    success?: (id: string) => unknown;
    /** Where the recipient and the content are in its request. */
    read?: (request: ReceivedRequest) => unknown[];
    /** A failure that another provider can solve. */
    busy?: { status: number; body: unknown };
    /** A notice that says that the message was opened. */
    opened?: (id: string) => { body: unknown; headers: Record<string, string> };
}

const ADAPTERS: PublishedAdapter[] = [
    { name: 'smtp', config: SMTP },
    {
        name: 'resend', host: 'api.resend.com',
        config: { apiKey: 'key', fromEmail: 'shop@example.com', webhookSigningSecret: `whsec_${WEBHOOK_SECRET}` },
        success: id => ({ id }),
        read: ({ body }) => [body.to[0], body.subject, body.html],
        busy: { status: 429, body: { name: 'rate_limit_exceeded', message: 'Too many requests' } },
        opened(id) {
            const body = { type: 'email.opened', data: { email_id: id } };
            const time = String(Math.floor(Date.now() / 1000));
            const signature = createHmac('sha256', Buffer.from(WEBHOOK_SECRET, 'base64')).update(`n-1.${time}.${JSON.stringify(body)}`).digest('base64');
            return { body, headers: { 'svix-id': 'n-1', 'svix-timestamp': time, 'svix-signature': `v1,${signature}` } };
        }
    },
    {
        name: 'mandrill-email', host: 'mandrillapp.com',
        config: { apiKey: 'key', fromEmail: 'shop@example.com' },
        success: id => [{ _id: id, status: 'sent' }],
        read: ({ body }) => [body.message.to[0].email, body.message.subject, body.message.html],
        busy: { status: 500, body: { status: 'error', name: 'GeneralError', message: 'Try again' } },
        opened: id => ({ body: { mandrill_events: JSON.stringify([{ event: 'open', msg: { _id: id } }]) }, headers: {} })
    },
    {
        name: 'onesignal', host: 'api.onesignal.com',
        config: { appId: 'app', apiKey: 'key', fromEmail: 'shop@example.com', webhookHeaderKey: 'X-Token', webhookHeaderValue: 'right' },
        success: id => ({ id }),
        read: ({ body }) => [body.email_to[0], body.email_subject, body.email_body],
        busy: { status: 429, body: { errors: ['Too many requests'] } },
        opened: id => ({ body: { kind: 'opened', message: { id } }, headers: { 'x-token': 'right' } })
    },
    {
        name: 'ses', host: 'ses.test',
        config: { region: 'us-east-1', accessKeyId: 'key', secretAccessKey: 'secret', fromEmail: 'shop@example.com', endpoint: 'https://ses.test' },
        success: id => ({ MessageId: id }),
        read: ({ body }) => [body.Destination.ToAddresses[0], body.Content.Simple.Subject.Data, body.Content.Simple.Body.Html.Data],
        busy: { status: 503, body: { message: 'Service unavailable' } }
    },
    {
        name: 'telegram', host: 'api.telegram.org', type: 'TELEGRAM', to: '12345',
        config: { botToken: '1:token' },
        success: id => ({ ok: true, result: { message_id: id } }),
        read: ({ body }) => [body.chat_id, 'Hello', body.text],
        busy: { status: 502, body: { ok: false, error_code: 502, description: 'Bad Gateway' } }
    },
    {
        name: 'generic-rest', host: 'rest.test', type: 'REST',
        config: { baseUrl: 'https://rest.test/send', method: 'POST', successStatus: '200' },
        success: id => ({ id }),
        read: ({ body }) => [body.to, body.subject, body.content],
        busy: { status: 503, body: {} }
    }
];

for (const { name, type, to = `${name}@example.com`, config, host, success, read, busy, opened } of ADAPTERS) {
    describe(`thormail-adapter-${name}`, () => {
        let workspace: TestWorkspace;
        let identifier: string;
        const providerId = `${name}-message`;
        const message = { to, subject: 'Hello', body: '<b>Text {{n}}</b>', data: { n: 1 }, ...type && { type } };

        before(async () => {
            identifier = await install(`thormail-adapter-${name}`, versionOf(name));
            workspace = await createWorkspace(name);
            await workspace.connect(identifier, config);
            if (host && success) providers.answers.set(host, () => ({ body: success(providerId) }));
        });

        test('sends a message with its content', async () => {
            const { status, json } = await workspace.send(message);
            assert.equal(status, 202, JSON.stringify(json));
            const result = await workspace.result(json.id);
            assert.equal(result.status, 'success', JSON.stringify(result));
            if (!host) {
                assert.equal((await firstMail(to)).HTML.trim(), '<b>Text 1</b>');
                return;
            }
            assert.equal(result.response.id, providerId);
            const request = providers.requests.findLast(received => received.host === host);
            assert.ok(request && read);
            const [recipient, subject, body] = read(request);
            assert.deepEqual([String(recipient), subject], [to, 'Hello']);
            assert.match(String(body), /Text 1/);
        });

        test('a message without data is sent too', async () => {
            const { json } = await workspace.send({ to, subject: 'Hello', body: 'Text', ...type && { type } });
            assert.equal((await workspace.result(json.id)).status, 'success');
        });

        if (opened) test('its notices change the message, and the false ones do not', async () => {
            const { json } = await workspace.send({ ...message, subject: 'Notices' });
            await workspace.result(json.id);
            const address = `/api/v1/webhooks/${workspace.id}/${identifier}`;
            const { body, headers } = opened(providerId);
            const isOpened = async () => (await workspace.manage('GET', '/api/queue/jobs')).jobs.some((job: { status: string }) => job.status === 'opened');
            if (Object.keys(headers).length > 0) {
                await call('POST', address, { body });
                assert.equal(await isOpened(), false);
            }
            assert.equal((await call('POST', address, { body, headers })).status, 200);
            await until('the opened message', isOpened);
        });

        if (host && busy) test('a busy provider is tried again later', async () => {
            providers.answers.set(host, () => busy);
            const { json } = await workspace.send({ ...message, subject: 'Busy' });
            const tries = () => providers.requests.filter(request => request.host === host && JSON.stringify(request.body).includes('Text 1')).length;
            const before = tries();
            await until('the first try', async () => tries() > before || (await workspace.status(json.id)).status === 'failed');
            await until('the wait for the next try', async () => (await workspace.status(json.id)).status === 'pending');
        });
    });
}
