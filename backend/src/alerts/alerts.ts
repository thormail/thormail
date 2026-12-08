import {
    type AlertChanges, type AlertSettings, changeAlertSettings, type ChannelName, isChannelName, readAlertSettings, readChannel, type TriggerName
} from '@thormail/shared/alert-settings';
import type { CredentialsCipher } from '@thormail/shared/credentials';
import { isObject, type JsonObject } from '@thormail/shared/json';
import type { Logger } from '@thormail/shared/logger';
import { HttpError } from '../http/errors.ts';
import type { SettingsStore } from '../settings/settings-store.ts';
import { restoreSecrets } from './alert-secrets.ts';
import { type AlertMessage, sendToChannel } from './channels.ts';

/** The settings are encrypted, because they have the secrets of the channels. */
export const ALERTS_KEY = 'notifications_config';

const TEST = { title: 'ThorMail test', lines: ['The connection works.'] };

export interface Alert extends AlertMessage {
    trigger: TriggerName;
    /** What it is about, for example one adapter. Each one has its own pause between alerts. */
    subject?: string;
}

/** Sends the alerts that the user turned on, to the channels of each one. */
export class Alerts {
    readonly #settings: SettingsStore;
    readonly #cipher: CredentialsCipher;
    readonly #logger: Logger;
    readonly #lastSent = new Map<string, number>();

    constructor({ settings, cipher, logger }: { settings: SettingsStore; cipher: CredentialsCipher; logger: Logger }) {
        this.#settings = settings;
        this.#cipher = cipher;
        this.#logger = logger;
    }

    /** With the secrets, so it is not for the browser. */
    async readSettings(): Promise<AlertSettings> {
        return this.#open((await this.#settings.read([ALERTS_KEY]))[ALERTS_KEY]);
    }

    /** Only changes what it gets, so two people can work at the same time. */
    async changeSettings(changes: AlertChanges): Promise<void> {
        await this.#settings.change(ALERTS_KEY, saved => {
            const current = this.#open(saved);
            const channels = isObject(changes.channels) && Object.fromEntries(Object.entries(changes.channels).map(([name, channel]) =>
                [name, isChannelName(name) && isObject(channel) ? restoreSecrets(name, channel, current.channels[name]) : channel]));
            return this.#cipher.encrypt(JSON.stringify(changeAlertSettings(current, { ...changes, ...channels && { channels } })));
        });
    }

    /** Sends a test with settings that may not be saved yet. @throws If it does not arrive. */
    async test(name: ChannelName, settings: JsonObject): Promise<void> {
        const { channels } = await this.readSettings();
        await sendToChannel<ChannelName>(name, readChannel(name, restoreSecrets(name, settings, channels[name])), TEST);
    }

    /** The same alert is not repeated until the pause of the settings ends. One that nobody received does not count. */
    async send({ trigger, subject = '', ...message }: Alert, now = Date.now()): Promise<void> {
        const { channels, triggers, global } = await this.readSettings();
        const { enabled, channels: names } = triggers[trigger];
        const key = `${trigger}:${subject}`;
        const pauseMs = global.cooldown_minutes * 60_000;
        if (!enabled || now - (this.#lastSent.get(key) ?? -Infinity) < pauseMs) return;

        for (const [oldKey, time] of this.#lastSent) if (now - time >= pauseMs) this.#lastSent.delete(oldKey);
        this.#lastSent.set(key, now); // Before sending, so a second alert at the same moment does not go too.
        const active = names.filter(isChannelName).filter(name => channels[name].enabled);
        const results = await Promise.allSettled(active.map(name => sendToChannel(name, channels[name], message)));
        for (const [index, result] of results.entries()) {
            if (result.status === 'rejected') this.#logger.error('Alert not sent', { error: result.reason, trigger, channel: active[index] });
        }
        if (!results.some(({ status }) => status === 'fulfilled')) this.#lastSent.delete(key);
    }

    /** @throws {HttpError} 409 if the key is another one. They are not empty: a change would replace what the right key can still open. */
    #open(saved: unknown): AlertSettings {
        try {
            return readAlertSettings(typeof saved === 'string' ? JSON.parse(this.#cipher.decrypt(saved)) : saved);
        } catch (error) {
            this.#logger.error('The settings of the alerts cannot be read. Check ENCRYPTION_KEY', { error });
            throw new HttpError(409, 'alerts.unreadable');
        }
    }
}
