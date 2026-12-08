import { type AlertSettings, type ChannelName, SECRET_FIELDS } from '@thormail/shared/alert-settings';
import { isObject, type JsonObject } from '@thormail/shared/json';
import { HttpError } from '../http/errors.ts';

/** What the browser gets in place of a secret. If it comes back, the secret did not change. */
const HIDDEN = '••••••••';

const hide = (value: unknown) => value ? HIDDEN : value;
const isHidden = (value: unknown) => value === HIDDEN;

function hideChannel(name: ChannelName, channel: JsonObject): JsonObject {
    const secrets = SECRET_FIELDS[name].map(field => [field, hide(channel[field])]);
    // The headers of a webhook usually have a password.
    const headers = isObject(channel.headers) && { headers: Object.fromEntries(Object.entries(channel.headers).map(([header, value]) => [header, hide(value)])) };
    return { ...channel, ...Object.fromEntries(secrets), ...headers };
}

/** The settings as the browser sees them. */
export const hideSecrets = ({ channels, ...settings }: AlertSettings) => ({
    ...settings,
    channels: Object.fromEntries(Object.entries(channels).map(([name, channel]) => [name, hideChannel(name as ChannelName, channel)]))
});

/** The user writes the address of these services, so a saved secret could go to another server. */
const ADDRESS_FIELDS: { [Name in ChannelName]?: string } = { ntfy: 'server_url', webhook: 'url' };

/**
 * Puts the saved secrets back in a channel that comes from the browser.
 * @throws {HttpError} 400 if the address is another one and a secret is the saved one: somebody could send it to their own server.
 */
export function restoreSecrets(name: ChannelName, given: JsonObject, saved: JsonObject): JsonObject {
    const restored = { ...given };
    const hidden = SECRET_FIELDS[name].filter(field => isHidden(given[field]));
    for (const field of hidden) restored[field] = saved[field];

    const givenHeaders = isObject(given.headers) ? given.headers : {};
    const hasHiddenHeaders = Object.values(givenHeaders).some(isHidden);
    if (hasHiddenHeaders) {
        const headers = isObject(saved.headers) ? saved.headers : {};
        restored.headers = Object.fromEntries(Object.entries(givenHeaders).map(([header, value]) => [header, isHidden(value) ? headers[header] : value]));
    }
    const address = ADDRESS_FIELDS[name];
    if (address && (hidden.length > 0 || hasHiddenHeaders) && restored[address] !== saved[address]) throw new HttpError(400, 'alerts.write_secrets');
    return restored;
}
