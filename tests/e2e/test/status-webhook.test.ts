import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { createWorkspace, firstMail, install, SMTP, SMTP_ADAPTER, type TestWorkspace, until } from './thormail.ts';

const ROOT = process.env.REPOSITORY ?? '/repository';
const APPLICATION = `https://${process.env.PUBLIC_ADDRESS}`;
const CONTROL = process.env.APPLICATION_URL ?? 'http://app-worker:8080';
const THORMAIL = process.env.THORMAIL_URL ?? 'http://app-backend:4000';

/** Its provider tells the delivery before it answers that it accepted the message. Some real ones are that fast. */
const QUICK_ADAPTER = `
export default class {
    static getMetadata() { return { name: 'Quick', description: 'A provider that tells the delivery at once' }; }
    static getConfigSchema() { return [{ name: 'webhook', label: 'Webhook', type: 'text', required: true }]; }
    constructor(config) { this.config = config; }
    async validateConfig() { return { success: true }; }
    async sendMail() {
        const id = crypto.randomUUID();
        const response = await fetch(this.config.webhook, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messageId: id, status: 'DELIVERED' })
        });
        if (!response.ok) return { success: false, isTemporary: false, error: 'The webhook answered ' + response.status };
        return { success: true, id };
    }
    async webhook(event) { return event; }
}`;

interface StatusEvent { eventId: string; id: string; event: string; adapterId: string | null; date: string }
interface Call { path: string; signature: string; body: string; answer: number; workspaceId: string; events: StatusEvent[] }

const callsTo = async (path: string): Promise<Call[]> =>
    (await (await fetch(`${CONTROL}/`)).json() as Call[]).filter(call => call.path === path).map(call => ({ ...call, ...JSON.parse(call.body) as Pick<Call, 'workspaceId' | 'events'> }));
const receivedIn = async (path: string) => (await callsTo(path)).filter(({ answer }) => answer === 204).flatMap(({ events }) => events);
const eventsOf = (path: string, count: number, timeoutMs?: number) => until(`${count} events in ${path}`, async () => {
    const events = await receivedIn(path);
    return events.length >= count ? events : undefined;
}, timeoutMs);

let smtp: string;
let shop: TestWorkspace;

before(async () => {
    smtp = await install(SMTP_ADAPTER.name, SMTP_ADAPTER.version);
    shop = await createWorkspace('Status webhook');
    await shop.connect(smtp, SMTP);
});

test('an application knows that its message was sent, and can check that ThorMail says it', async () => {
    const { status, json } = await shop.send({ to: 'told@example.com', subject: 'Told', webhookUrl: `${APPLICATION}/told` });
    assert.equal(status, 202);
    const [event] = await eventsOf('/told', 1);
    assert.deepEqual([event!.id, event!.event, event!.adapterId], [json.id, 'sent', smtp]);
    await firstMail('told@example.com');

    const [call] = await callsTo('/told');
    assert.equal(call!.workspaceId, shop.id);
    const [, seconds = '', signature] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(call!.signature) ?? [];
    assert.equal(signature, createHmac('sha256', shop.apiKey).update(`${seconds}.${call!.body}`).digest('hex'));
    assert.ok(Math.abs(Date.now() / 1000 - Number(seconds)) < 60);
});

test('each message of a batch is told once, and a cancelled one too', async () => {
    const { json } = await shop.sendBatch({
        subject: 'Batch', webhookUrl: `${APPLICATION}/batch`, emails: Array.from({ length: 100 }, (_, index) => ({ to: `batch${index}@example.com` }))
    });
    const events = await eventsOf('/batch', 100);
    assert.deepEqual(events.map(({ id }) => id).sort(), [...json.ids].sort());
    assert.equal(new Set(events.map(({ eventId }) => eventId)).size, 100);
    assert.ok((await callsTo('/batch')).every(call => call.events.length <= 100));

    const later = await shop.send({ to: 'cancelled@example.com', subject: 'Later', webhookUrl: `${APPLICATION}/cancelled`, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
    const { jobs: [job] } = await shop.manage('GET', '/api/queue/jobs?search=cancelled%40example.com');
    await shop.manage('POST', `/api/queue/jobs/${job.id}/discard`);
    const [cancelled] = await eventsOf('/cancelled', 1);
    assert.deepEqual([cancelled!.id, cancelled!.event], [later.json.id, 'discarded']);
});

test('an application that was down receives the same event later, and a redirect is not followed', async () => {
    await shop.send({ to: 'moved@example.com', subject: 'Moved', webhookUrl: `${APPLICATION}/moved/a` });
    await shop.send({ to: 'down@example.com', subject: 'Down', webhookUrl: `${APPLICATION}/down-once/a` });
    const [event] = await eventsOf('/down-once/a', 1, 60_000);
    const calls = await callsTo('/down-once/a');
    assert.deepEqual(calls.map(({ answer }) => answer), [500, 204]);
    assert.equal(calls[0]!.events[0]!.eventId, event!.eventId);
    assert.ok((await callsTo('/moved/a')).length > 0);
    assert.deepEqual(await callsTo('/followed'), []);
});

test('an address of the own network is refused', async () => {
    for (const webhookUrl of ['https://127.0.0.1/', 'https://172.17.0.1/', 'https://169.254.169.254/latest', 'https://localhost/', 'http://example.com/']) {
        const { status, json } = await shop.send({ to: 'private@example.com', subject: 'Private', webhookUrl });
        assert.deepEqual([status, json.code], [400, 'invalid_webhook_url'], webhookUrl);
    }
});

test('a provider that tells the delivery before it answers does not lose it', async context => {
    const { startNpmRegistry } = await import(join(ROOT, 'shared/test/npm-registry.ts')) as {
        startNpmRegistry: (host: string) => Promise<{ url: string; close: () => void; publish: (name: string, version: string, code: string) => Promise<void> }>;
    };
    const host = Object.values(networkInterfaces()).flat().find(item => item?.family === 'IPv4' && !item.internal)!.address;
    const npm = await startNpmRegistry(host);
    await npm.publish('thormail-adapter-quick', '1.0.0', QUICK_ADAPTER);
    await shop.manage('PUT', '/api/settings/global', { npm_registry: npm.url });
    context.after(async () => {
        await shop.manage('PUT', '/api/settings/global', { npm_registry: '' });
        npm.close();
    });
    const quick = await install('thormail-adapter-quick', '1.0.0');
    const workspace = await createWorkspace('Quick provider');
    await workspace.connect(quick, { webhook: `${THORMAIL}/api/v1/webhooks/${workspace.id}/${quick}` });

    const { json } = await workspace.sendBatch({
        subject: 'Quick', webhookUrl: `${APPLICATION}/quick`, emails: Array.from({ length: 50 }, (_, index) => ({ to: `quick${index}@example.com` }))
    });
    const events = await eventsOf('/quick', 100, 60_000);
    for (const id of json.ids as string[]) {
        const own = events.filter(event => event.id === id).sort((one, other) => one.date.localeCompare(other.date));
        assert.deepEqual(own.map(({ event }) => event), ['sent', 'delivered']);
    }
});
