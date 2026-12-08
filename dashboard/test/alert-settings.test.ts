import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAlertSettings, SECRET_FIELDS } from '@thormail/shared/alert-settings';
import { ALERT_CHANNELS, type AlertSettings, CHANNEL_NAMES, channelsOf, LIMITS, readChannel, switchTrigger, TRIGGER_NAMES } from '../src/alerts/alert-settings.ts';

const create = (active: string[], channels: string[] = []): AlertSettings => readAlertSettings({
    channels: Object.fromEntries(active.map(name => [name, { enabled: true }])), triggers: { no_workers: { channels } }, global: {}
}) as unknown as AlertSettings;

test('the dashboard knows every channel, alert and limit that the backend can save', () => {
    const { channels, triggers } = create([]);
    assert.deepEqual(Object.keys(channels).sort(), [...CHANNEL_NAMES].sort());
    assert.deepEqual(Object.keys(triggers).sort(), [...TRIGGER_NAMES].sort());
    for (const name of CHANNEL_NAMES) {
        assert.deepEqual(Object.keys(channels[name]).sort(), ['enabled', ...ALERT_CHANNELS[name].fields.map(field => field.name)].sort());
    }
    for (const name of CHANNEL_NAMES) assert.deepEqual(ALERT_CHANNELS[name].fields.filter(({ type }) => type === 'secret').map(field => field.name), SECRET_FIELDS[name]);
    const limits = Object.values(triggers).flatMap(trigger => Object.keys(trigger)).filter(name => name !== 'enabled' && name !== 'channels');
    assert.deepEqual([...new Set(limits)].sort(), [...LIMITS].sort());
});

test('an alert that is turned on always has a place to go', () => {
    const turn = (settings: AlertSettings): AlertSettings => ({ ...settings, triggers: { ...settings.triggers, no_workers: switchTrigger(settings, 'no_workers') } });
    const channels = (settings: AlertSettings) => channelsOf(turn(settings), 'no_workers');
    assert.deepEqual(channels(create(['slack', 'ntfy'])), ['slack', 'ntfy']);
    assert.deepEqual(channels(create(['slack', 'ntfy'], ['ntfy'])), ['ntfy']);
    assert.deepEqual(channels(create(['slack'], ['telegram'])), ['slack']);
    const off = turn(turn(create(['slack']))).triggers.no_workers;
    assert.deepEqual([off.enabled, off.channels], [false, ['slack']]);
});

test('the headers of a webhook are an object', () => {
    assert.deepEqual(readChannel('webhook', { url: ' https://a.b ', method: 'PUT', headers: '{"x":"1"}' }), { url: 'https://a.b', method: 'PUT', headers: { x: '1' } });
    assert.deepEqual(readChannel('webhook', { url: 'u' }).headers, {});
    for (const headers of ['{', '[]', '1']) assert.throws(() => readChannel('webhook', { headers }), SyntaxError);
});
