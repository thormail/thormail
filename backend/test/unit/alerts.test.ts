import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { type ChannelName, readAlertSettings, readChannel } from '@thormail/shared/alert-settings';
import { createCredentialsCipher } from '@thormail/shared/credentials';
import { createLogger } from '@thormail/shared/logger';
import { hideSecrets, restoreSecrets } from '../../src/alerts/alert-secrets.ts';
import { Alerts } from '../../src/alerts/alerts.ts';
import { sendToChannel } from '../../src/alerts/channels.ts';
import type { SettingsStore } from '../../src/settings/settings-store.ts';

interface Sent { url: string; method: string; headers: Record<string, string>; body: string }
let sent: Sent[];
let status: number;
const lines: string[] = [];
const logger = createLogger({ service: 'test', write: line => { lines.push(line); } });

beforeEach(() => {
    sent = [];
    status = 200;
    mock.method(globalThis, 'fetch', async (url: string, options: Omit<Sent, 'url'>) => {
        sent.push({ url, method: options.method, headers: options.headers, body: options.body });
        return new Response('ok', { status });
    });
});
afterEach(() => mock.restoreAll());

const message = { title: 'Title', lines: ['Workspace: <b>@everyone</b>'] };

test('each service receives the request that it expects', async () => {
    const channels: [ChannelName, object, string][] = [
        ['slack', { webhook_url: 'https://slack.test/hook' }, 'https://slack.test/hook'],
        ['telegram', { bot_token: '1:secret', chat_id: -100 }, 'https://api.telegram.org/bot1:secret/sendMessage'],
        ['discord', { webhook_url: 'https://discord.test/hook' }, 'https://discord.test/hook'],
        ['ntfy', { server_url: 'https://ntfy.test/', topic: 'my topic' }, 'https://ntfy.test/my%20topic'],
        ['opsgenie', { api_key: 'key', region: 'eu' }, 'https://api.eu.opsgenie.com/v2/alerts'],
        ['webhook', { url: 'https://hook.test', method: 'PUT', headers: { 'x-key': 'one' } }, 'https://hook.test']
    ];
    for (const [name, settings, url] of channels) {
        await sendToChannel<ChannelName>(name, readChannel(name, settings), message);
        assert.equal(sent.at(-1)?.url, url, name);
    }
    const body = (index: number) => JSON.parse(sent[index]!.body);
    assert.equal(body(0).channel, '#alerts');
    assert.match(body(0).text, /&lt;b&gt;@everyone/, 'Slack does not call anybody');
    assert.match(body(1).text, /&lt;b&gt;/);
    assert.equal(body(1).chat_id, '-100');
    assert.deepEqual(body(2).allowed_mentions, { parse: [] });
    assert.equal(sent[4]!.headers.authorization, 'GenieKey key');
    assert.deepEqual([sent[5]!.method, sent[5]!.headers['x-key'], body(5).source], ['PUT', 'one', 'ThorMail']);
});

test('an error does not show the address of the channel', async () => {
    status = 500;
    const settings = readChannel('telegram', { bot_token: '1:secret', chat_id: '1' });
    await assert.rejects(sendToChannel('telegram', settings, message), (error: Error) => /500/.test(error.message) && !/secret/.test(error.message));
    await assert.rejects(sendToChannel('slack', readChannel('slack', {}), message), /webhook_url/);
});

test('a channel only calls http addresses, never follows a redirect, and says why it failed', async () => {
    await assert.rejects(sendToChannel('webhook', readChannel('webhook', { url: 'file:///etc/passwd' }), message), /http/);
    await sendToChannel('webhook', readChannel('webhook', { url: 'https://hook.test' }), message);
    mock.restoreAll();
    mock.method(globalThis, 'fetch', async (_url: string, options: { redirect?: string }) => {
        assert.equal(options.redirect, 'error');
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    });
    await assert.rejects(sendToChannel('webhook', readChannel('webhook', { url: 'https://secret.test/x' }), message),
        (error: Error) => /ENOTFOUND/.test(error.message) && !/secret/.test(error.message));
});

test('saved settings of any version can be read', () => {
    const settings = readAlertSettings({
        channels: { slack: { enabled: true, webhook_url: 'https://slack.test', channel: '' }, old: { enabled: true } },
        triggers: { no_workers: { enabled: true, threshold_minutes: '7', channels: ['slack', 'old', 3] }, stuck_jobs: { threshold_minutes: -1 } }
    });
    assert.deepEqual(settings.channels.slack, { enabled: true, webhook_url: 'https://slack.test', channel: '#alerts', username: 'ThorMail Monitor' });
    assert.deepEqual(settings.triggers.no_workers, { enabled: true, threshold_minutes: 7, channels: ['slack'] });
    assert.equal(settings.triggers.stuck_jobs.threshold_minutes, 15);
    assert.deepEqual([settings.global.cooldown_minutes, Object.keys(settings.channels).length], [15, 6]);
    assert.deepEqual(readAlertSettings(undefined), readAlertSettings({}));
});

test('an alert is not repeated during the pause, and one that nobody received is tried again', async () => {
    const saved = readAlertSettings({
        channels: { slack: { enabled: true, webhook_url: 'https://slack.test' }, discord: { webhook_url: 'https://discord.test' } },
        triggers: { high_latency: { enabled: true, channels: ['slack', 'discord'] } }
    });
    const cipher = createCredentialsCipher('key');
    const alerts = new Alerts({ cipher, settings: { read: async () => ({ notifications_config: cipher.encrypt(JSON.stringify(saved)) }) } as unknown as SettingsStore, logger });
    const send = (subject: string, minutes: number) => alerts.send({ trigger: 'high_latency', subject, ...message }, minutes * 60_000);

    status = 500;
    await send('one', 0);
    assert.match(lines.at(-1) ?? '', /"channel":"slack"/);
    status = 200;
    await Promise.all([send('one', 1), send('one', 1)]);
    assert.equal(sent.length, 2, 'the failed one and one more');
    await send('two', 2);
    await send('one', 15);
    assert.equal(sent.length, 3, 'each subject has its own pause');
    await send('one', 16);
    assert.equal(sent.length, 4);
    await alerts.send({ trigger: 'no_workers', ...message });
    assert.equal(sent.length, 4, 'a trigger that is off sends nothing');
});

test('the browser never gets a secret, and what it sends back keeps the saved one', () => {
    const { channels } = readAlertSettings({ channels: {
        slack: { webhook_url: 'secret' }, telegram: { bot_token: 'secret', chat_id: '7' }, discord: { webhook_url: 'secret' },
        ntfy: { topic: 'secret' }, opsgenie: { api_key: 'secret' }, webhook: { url: 'secret', headers: { 'x-key': 'secret', empty: '' } }
    } });
    const hidden = hideSecrets(readAlertSettings({ channels })).channels;
    assert.doesNotMatch(JSON.stringify(hidden), /secret/);
    assert.equal(hidden.telegram?.chat_id, '7');
    assert.equal(hideSecrets(readAlertSettings({})).channels.slack?.webhook_url, '', 'an empty field stays empty');
    for (const name of Object.keys(channels) as ChannelName[]) assert.deepEqual(restoreSecrets(name, hidden[name]!, channels[name]), channels[name], name);
    assert.equal(restoreSecrets('slack', { ...hidden.slack, webhook_url: 'new' }, channels.slack).webhook_url, 'new');
});

test('the saved secrets never go to another address', () => {
    const { webhook, ntfy } = readAlertSettings({ channels: { webhook: { url: 'https://mine.test', headers: { 'x-key': 'secret' } }, ntfy: { topic: 'secret' } } }).channels;
    const hidden = hideSecrets(readAlertSettings({ channels: { webhook, ntfy } })).channels;
    const refused = { status: 400, message: 'alerts.write_secrets' };
    assert.throws(() => restoreSecrets('webhook', { ...hidden.webhook, url: 'https://other.test' }, webhook), refused);
    assert.throws(() => restoreSecrets('ntfy', { ...hidden.ntfy, server_url: 'https://other.test' }, ntfy), refused);
    assert.deepEqual(restoreSecrets('webhook', { url: 'https://other.test', headers: { a: 'b' } }, webhook).headers, { a: 'b' });
    assert.equal(restoreSecrets('ntfy', { server_url: 'https://other.test', topic: 'new' }, ntfy).topic, 'new');
});

test('settings of another key are reported and never replaced, so the old key still opens them', async () => {
    const oldCipher = createCredentialsCipher('another key');
    const original = oldCipher.encrypt(JSON.stringify({ global: { cooldown_minutes: 7 } }));
    let saved: unknown = original;
    const settings = { read: async () => ({ notifications_config: saved }), change: async (_key: string, change: (value: unknown) => unknown) => { saved = change(saved); } };
    const open = (cipher: typeof oldCipher) => new Alerts({ cipher, settings: settings as unknown as SettingsStore, logger });
    const alerts = open(createCredentialsCipher('key'));
    const unreadable = { status: 409, message: 'alerts.unreadable' };
    await assert.rejects(alerts.readSettings(), unreadable);
    assert.match(lines.at(-1) ?? '', /ENCRYPTION_KEY/);
    await assert.rejects(alerts.changeSettings({ global: { cooldown_minutes: 5 } }), unreadable);
    await assert.rejects(alerts.test('slack', { webhook_url: 'https://slack.test' }), unreadable);
    assert.equal(saved, original);
    assert.equal((await open(oldCipher).readSettings()).global.cooldown_minutes, 7);
});

test('a limit of an alert is whole when it counts, and never too large for the database', () => {
    const { triggers } = readAlertSettings({ triggers: {
        high_failure_rate: { minimum_emails: '10.5', threshold_percentage: 12.5 },
        no_workers: { threshold_minutes: 1e10 },
        email_spike: { spike_multiplier: 2.5 }
    } });
    assert.deepEqual([triggers.high_failure_rate.minimum_emails, triggers.high_failure_rate.threshold_percentage], [11, 12.5]);
    assert.equal(triggers.no_workers.threshold_minutes, 1_000_000);
    assert.equal(triggers.email_spike.spike_multiplier, 2.5);
});
