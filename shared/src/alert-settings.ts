import { isObject, type JsonObject } from './json.ts';

/** The channels and their fields, with the values of a new installation. */
const CHANNELS = {
    slack: { enabled: false, webhook_url: '', channel: '#alerts', username: 'ThorMail Monitor' },
    telegram: { enabled: false, bot_token: '', chat_id: '' },
    discord: { enabled: false, webhook_url: '', username: 'ThorMail Monitor' },
    ntfy: { enabled: false, server_url: 'https://ntfy.sh', topic: '', priority: 'default', tags: 'warning' },
    opsgenie: { enabled: false, api_key: '', region: 'us', priority: 'P3' },
    webhook: { enabled: false, url: '', method: 'POST', headers: {} as JsonObject }
};

/** What can cause an alert. `channels` says where each one is sent. */
const TRIGGERS = {
    no_workers: { enabled: false, threshold_minutes: 5, channels: [] as string[] },
    no_sends_with_queue: { enabled: false, threshold_minutes: 15, channels: [] as string[] },
    empty_queue: { enabled: false, threshold_minutes: 60, channels: [] as string[] },
    reputation_drop: { enabled: false, threshold_percentage: 50, channels: [] as string[] },
    worker_connected: { enabled: false, channels: [] as string[] },
    worker_disconnected: { enabled: false, channels: [] as string[] },
    backend_restarted: { enabled: false, channels: [] as string[] },
    high_failure_rate: { enabled: false, threshold_percentage: 20, minimum_emails: 10, channels: [] as string[] },
    queue_backlog_growing: { enabled: false, growth_threshold_percentage: 50, minimum_threshold: 100, channels: [] as string[] },
    no_active_adapters: { enabled: false, channels: [] as string[] },
    stuck_jobs: { enabled: false, threshold_minutes: 15, minimum_count: 5, channels: [] as string[] },
    email_spike: { enabled: false, spike_multiplier: 3, time_window_minutes: 5, minimum_threshold: 100, channels: [] as string[] },
    high_latency: { enabled: false, threshold_ms: 5000, time_window_minutes: 30, minimum_samples: 5, channels: [] as string[] }
};

const GLOBAL = { cooldown_minutes: 15 };

export type ChannelSettings = typeof CHANNELS;
export type ChannelName = keyof ChannelSettings;
export type TriggerSettings = typeof TRIGGERS;
export type TriggerName = keyof TriggerSettings;

export interface AlertSettings {
    channels: ChannelSettings;
    triggers: TriggerSettings;
    global: typeof GLOBAL;
}

/** The fields that let somebody use the account of the user, or read the alerts. */
export const SECRET_FIELDS: Record<ChannelName, readonly string[]> = {
    slack: ['webhook_url'], telegram: ['bot_token'], discord: ['webhook_url'], ntfy: ['topic'], opsgenie: ['api_key'], webhook: ['url']
};

export const isChannelName = (name: unknown): name is ChannelName => typeof name === 'string' && Object.hasOwn(CHANNELS, name);

/** No limit of an alert needs more, and PostgreSQL receives each one as an integer or a number that fits. */
export const MAX_LIMIT = 1_000_000;

/** Minutes, milliseconds and counts are whole. Only percentages and multipliers can have decimals. */
export const isWholeLimit = (name: string): boolean => !name.includes('percentage') && name !== 'spike_multiplier';

/** Takes a value only if it has the type of the default one. A form can send a number as a text. */
function readLike(name: string, value: unknown, defaultValue: unknown): unknown {
    if (typeof defaultValue === 'number') {
        const number = typeof value === 'string' && value.trim() ? Number(value) : value;
        if (typeof number !== 'number' || !Number.isFinite(number) || number < 0) return defaultValue;
        const limited = Math.min(number, MAX_LIMIT);
        return isWholeLimit(name) ? Math.round(limited) : limited;
    }
    if (Array.isArray(defaultValue)) return Array.isArray(value) ? value.filter(isChannelName) : defaultValue;
    // The identifier of a Telegram chat can come as a number. An empty field means the default.
    if (typeof defaultValue === 'string') return typeof value === 'string' || typeof value === 'number' ? String(value) || defaultValue : defaultValue;
    return typeof value === typeof defaultValue && value !== null && !Array.isArray(value) ? value : defaultValue;
}

function readFields<Fields extends object>(input: unknown, defaults: Fields): Fields {
    const given = isObject(input) ? input : {};
    return Object.fromEntries(Object.entries(defaults).map(([name, value]) => [name, readLike(name, given[name], value)])) as Fields;
}

function readGroup<Group extends object>(input: unknown, defaults: Group): Group {
    const given = isObject(input) ? input : {};
    return Object.fromEntries(Object.entries(defaults).map(([name, fields]) => [name, readFields(given[name], fields)])) as Group;
}

export const readChannel = <Name extends ChannelName>(name: Name, input: unknown) => readFields(input, CHANNELS[name]);

/** Some channels, triggers or limits. The others do not change. */
export interface AlertChanges {
    channels?: unknown;
    triggers?: unknown;
    global?: unknown;
}

export function changeAlertSettings(current: AlertSettings, changes: AlertChanges): AlertSettings {
    const join = (saved: object, changed: unknown) => isObject(changed) ? { ...saved, ...changed } : saved;
    return readAlertSettings({
        channels: join(current.channels, changes.channels), triggers: join(current.triggers, changes.triggers), global: join(current.global, changes.global)
    });
}

/** Completes what is missing and ignores what is unknown, so saved settings of any version can be used. */
export function readAlertSettings(input: unknown): AlertSettings {
    const given = isObject(input) ? input : {};
    return { channels: readGroup(given.channels, CHANNELS), triggers: readGroup(given.triggers, TRIGGERS), global: readFields(given.global, GLOBAL) };
}
