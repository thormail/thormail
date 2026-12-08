import { withoutFinalSlashes } from '@thormail/shared/address';
import type { ChannelName, ChannelSettings } from '@thormail/shared/alert-settings';
import { escapeHtml } from '../lib/html.ts';

const TIMEOUT_MS = 10_000;
const MAX_OPSGENIE_MESSAGE = 130;
const WEBHOOK_METHODS = new Set(['POST', 'PUT', 'PATCH']);

export interface AlertMessage {
    title: string;
    lines: string[];
}

interface AlertRequest {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body: string | object;
}

/** Slack reads `<!channel>` or `<@user>` in a name as a call to many people. */
const escapeSlack = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const toText = ({ title, lines }: AlertMessage) => [title, '', ...lines].join('\n').trim();

function required(value: string, name: string): string {
    if (!value) throw new Error(`"${name}" is not configured`);
    return value;
}

/** The request that each service expects. */
const REQUESTS: { [Name in ChannelName]: (settings: ChannelSettings[Name], message: AlertMessage) => AlertRequest } = {
    slack: ({ webhook_url: url, channel, username }, message) => ({
        url: required(url, 'webhook_url'),
        body: { text: `*${escapeSlack(message.title)}*\n\n${escapeSlack(message.lines.join('\n'))}`, channel, username, icon_emoji: ':warning:' }
    }),
    telegram: ({ bot_token: token, chat_id: chatId }, { title, lines }) => ({
        url: `https://api.telegram.org/bot${required(token, 'bot_token')}/sendMessage`,
        body: {
            chat_id: required(chatId, 'chat_id'), parse_mode: 'HTML',
            text: `<b>${escapeHtml(title)}</b>\n\n${escapeHtml(lines.join('\n'))}`
        }
    }),
    discord: ({ webhook_url: url, username }, { title, lines }) => ({
        url: required(url, 'webhook_url'),
        // Without this, a name with @everyone would notify everybody.
        body: { content: `**${title}**\n\n${lines.join('\n')}`, username, allowed_mentions: { parse: [] } }
    }),
    ntfy: ({ server_url: server, topic, priority, tags }, message) => ({
        url: `${withoutFinalSlashes(required(server, 'server_url'))}/${encodeURIComponent(required(topic, 'topic'))}`,
        headers: { title: 'ThorMail Alert', priority, tags },
        body: toText(message)
    }),
    opsgenie: ({ api_key: key, region, priority }, message) => ({
        url: `https://api.${region === 'eu' ? 'eu.' : ''}opsgenie.com/v2/alerts`,
        headers: { authorization: `GenieKey ${required(key, 'api_key')}` },
        body: { message: message.title.slice(0, MAX_OPSGENIE_MESSAGE), description: toText(message), priority, source: 'ThorMail' }
    }),
    webhook: ({ url, method, headers }, message) => ({
        url: required(url, 'url'),
        method: WEBHOOK_METHODS.has(method) ? method : 'POST',
        headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, String(value)])),
        body: { message: toText(message), timestamp: new Date().toISOString(), source: 'ThorMail' }
    })
};

/** @throws If the channel is not complete, or the service does not accept the message. The error never has the address, which can be secret. */
export async function sendToChannel<Name extends ChannelName>(name: Name, settings: ChannelSettings[Name], message: AlertMessage): Promise<void> {
    const { url, method = 'POST', headers, body } = REQUESTS[name](settings, message);
    if (!/^https?:$/.test(URL.parse(url)?.protocol ?? '')) throw new Error(`The address of ${name} must start with http:// or https://`);
    let response: Response;
    try {
        response = await fetch(url, {
            method,
            headers: { ...(typeof body === 'object' && { 'content-type': 'application/json' }), ...headers },
            body: typeof body === 'object' ? JSON.stringify(body) : body,
            // A redirect would take the headers of the channel, which can be secret, to another address.
            redirect: 'error',
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });
    } catch (error) {
        // The reason helps, and the address stays out because it can be secret.
        const reason = (error as { cause?: { code?: unknown } }).cause?.code ?? (error as Error).name;
        throw new Error(`${name} did not answer, or its settings are not valid (${String(reason)})`);
    }
    await response.body?.cancel();
    if (!response.ok) throw new Error(`${name} answered with the status ${response.status}`);
}
