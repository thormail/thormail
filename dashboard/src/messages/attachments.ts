import { isObject } from '@thormail/shared/json';
import type { MessageContent } from './message.ts';

/** One file that the request gave to the adapter in `data.attachments`. */
export interface Attachment {
    /** Empty when the request gave no name. */
    name: string;
    /** Only a web address: anything else is not opened from the dashboard. */
    address: string | undefined;
    /** For a file that came inside the request. */
    bytes: number | undefined;
}

const WEB_ADDRESS = /^https?:\/\//i;

const lastPart = (address: string) => decodeURIComponent(new URL(address).pathname.split('/').pop() ?? '');

function sizeOf(content: unknown, encoding: unknown): number | undefined {
    if (typeof content !== 'string') return undefined;
    if (encoding === 'base64') return Math.floor(content.replace(/=+$/, '').length * 3 / 4);
    return new TextEncoder().encode(content).length;
}

/**
 * The attachments of a message, as the request wrote them. ThorMail keeps no files: the adapter downloads them or takes
 * them from the request when it sends. `href` and `path` are the names that the SMTP adapter uses.
 */
export function attachmentsOf({ data }: Pick<MessageContent, 'data'>): Attachment[] {
    const list = isObject(data) ? data.attachments : undefined;
    if (!Array.isArray(list)) return [];
    return list.filter(isObject).map(item => {
        const source = [item.href, item.path].find(value => typeof value === 'string' && WEB_ADDRESS.test(value)) as string | undefined;
        let name = typeof item.filename === 'string' ? item.filename : '';
        try {
            if (!name && source) name = lastPart(source);
        } catch {
            // An address that cannot be read has no name to show.
        }
        return { name, address: source, bytes: sizeOf(item.content, item.encoding) };
    });
}
