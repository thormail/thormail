import type { ChannelName, TriggerName } from '@thormail/shared/alert-settings';
import { isObject } from '@thormail/shared/json';
import { Bell, Hash, type LucideIcon, MessagesSquare, Send, Siren, Webhook } from 'lucide-react';

type Values = Record<string, unknown>;
export type Channel = Values & { enabled: boolean };
export type Trigger = Values & { enabled: boolean; channels: string[] };

/** The server completes what is missing, so every channel and trigger is always here. */
export interface AlertSettings {
    channels: Record<ChannelName, Channel>;
    triggers: Record<TriggerName, Trigger>;
    global: { cooldown_minutes: number };
}

type ChannelField = { name: string } & ({ type: 'text' | 'secret' | 'object' } | { type: 'choice'; options: string[] });

/** Where an alert can go, and what each service needs. The first fields are the ones that nobody can leave empty. */
export const ALERT_CHANNELS = {
    slack: { name: 'Slack', Icon: Hash, required: 1, fields: [{ name: 'webhook_url', type: 'secret' }, { name: 'channel', type: 'text' }, { name: 'username', type: 'text' }] },
    telegram: { name: 'Telegram', Icon: Send, required: 2, fields: [{ name: 'bot_token', type: 'secret' }, { name: 'chat_id', type: 'text' }] },
    discord: { name: 'Discord', Icon: MessagesSquare, required: 1, fields: [{ name: 'webhook_url', type: 'secret' }, { name: 'username', type: 'text' }] },
    ntfy: {
        name: 'ntfy', Icon: Bell, required: 2,
        fields: [{ name: 'topic', type: 'secret' }, { name: 'server_url', type: 'text' }, { name: 'priority', type: 'choice', options: ['min', 'low', 'default', 'high', 'urgent'] }, { name: 'tags', type: 'text' }]
    },
    opsgenie: {
        name: 'Opsgenie', Icon: Siren, required: 1,
        fields: [{ name: 'api_key', type: 'secret' }, { name: 'region', type: 'choice', options: ['us', 'eu'] }, { name: 'priority', type: 'choice', options: ['P1', 'P2', 'P3', 'P4', 'P5'] }]
    },
    webhook: { name: 'Webhook', Icon: Webhook, required: 1, fields: [{ name: 'url', type: 'secret' }, { name: 'method', type: 'choice', options: ['POST', 'PUT', 'PATCH'] }, { name: 'headers', type: 'object' }] }
} as const satisfies Record<ChannelName, { name: string; Icon: LucideIcon; required: number; fields: ChannelField[] }>;

export const CHANNEL_NAMES = Object.keys(ALERT_CHANNELS) as ChannelName[];

/** The most serious first. */
export const TRIGGER_NAMES = [
    'no_workers', 'no_active_adapters', 'no_sends_with_queue', 'high_failure_rate', 'stuck_jobs', 'reputation_drop', 'high_latency',
    'queue_backlog_growing', 'email_spike', 'empty_queue', 'worker_disconnected', 'worker_connected', 'backend_restarted'
] as const satisfies TriggerName[];

/** The numbers of the triggers. The same one has the same meaning in all of them. */
export const LIMITS = [
    'threshold_minutes', 'threshold_percentage', 'threshold_ms', 'growth_threshold_percentage', 'spike_multiplier',
    'time_window_minutes', 'minimum_emails', 'minimum_threshold', 'minimum_count', 'minimum_samples'
] as const;

export const limitsOf = (trigger: Trigger) => LIMITS.filter(name => typeof trigger[name] === 'number');

export const activeChannels = ({ channels }: AlertSettings): ChannelName[] => CHANNEL_NAMES.filter(name => channels[name].enabled);

/** The channels that get this alert now. One that was turned off later does not count. */
export const channelsOf = (settings: AlertSettings, name: TriggerName): ChannelName[] =>
    activeChannels(settings).filter(channel => settings.triggers[name].channels.includes(channel));

/** An alert that is turned on without a place to go would never arrive, so it goes to all of them. */
export function switchTrigger(settings: AlertSettings, name: TriggerName): Trigger {
    const trigger = settings.triggers[name];
    if (trigger.enabled) return { ...trigger, enabled: false };
    return { ...trigger, enabled: true, channels: channelsOf(settings, name).length > 0 ? trigger.channels : activeChannels(settings) };
}

/** Reads the form of a channel. @throws SyntaxError if a field that has an object has a mistake. */
export function readChannel(name: ChannelName, values: Record<string, string>): Values {
    const fields: readonly ChannelField[] = ALERT_CHANNELS[name].fields;
    return Object.fromEntries(fields.map(field => {
        const value = values[field.name]?.trim() ?? '';
        if (field.type !== 'object') return [field.name, value];
        const object: unknown = JSON.parse(value || '{}');
        if (!isObject(object)) throw new SyntaxError('Not an object');
        return [field.name, object];
    }));
}
