const TAG = /<(?:!doctype|!--|\/?[a-z])[^>]*>/i;

/** Other channels, such as chats, send plain text. */
export const isHtml = (content: string): boolean => TAG.test(content);

const REMOTE = /(?:src|srcset|background)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\//i;

/** Images of other servers. A normal link is not one of them. */
export const hasRemoteContent = (content: string): boolean => REMOTE.test(content);

/** A message has no use for them here, and one of them can open another page in the frame. The space keeps the rest from becoming a new tag. */
const META = /<meta\b[^>]*>/gi;

/**
 * A page with the message, for a frame with an empty `sandbox`: there it has no scripts, forms or access to the dashboard.
 * It does not load style sheets of other servers, and most email programs do not either.
 * The policy goes first, so nothing in the message can be loaded before it or change it.
 */
export function toSafePage(content: string, { withImages }: { withImages: boolean }): string {
    const remote = withImages ? ' https: http:' : '';
    const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${remote}; font-src data:${remote}`;
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light">${content.replace(META, ' ')}`;
}
