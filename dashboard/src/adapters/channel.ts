import { Bell, type LucideIcon, Mail, MessageCircle, MessageSquareText, Webhook } from 'lucide-react';

/** What an adapter sends, as a person says it. */
export type Channel = 'email' | 'chat' | 'sms' | 'push' | 'api';

/** In the order of the repository. */
export const CHANNELS: { channel: Channel; Icon: LucideIcon }[] = [
    { channel: 'email', Icon: Mail }, { channel: 'chat', Icon: MessageCircle }, { channel: 'sms', Icon: MessageSquareText },
    { channel: 'push', Icon: Bell }, { channel: 'api', Icon: Webhook }
];

/** The words that the authors use, from the most exact to the most general. */
const WORDS: [Channel, string[]][] = [
    ['sms', ['sms']], ['push', ['push']], ['email', ['email', 'mail', 'smtp']],
    ['chat', ['chat', 'messaging', 'messenger']], ['api', ['api', 'rest', 'webhook', 'http']]
];

/** @param words The keywords of a package, or the type that an adapter declares. */
export function findChannel(words: string[]): Channel {
    const known = new Set(words.map(word => word.toLowerCase()));
    return WORDS.find(([, names]) => names.some(name => known.has(name)))?.[0] ?? 'email';
}
