type TokenKind = 'text' | 'comment' | 'variable' | 'tag' | 'name' | 'string';

export interface Token {
    kind: TokenKind;
    text: string;
}

const PARTS = /(?<comment><!--[\s\S]*?(?:-->|$))|(?<variable>\{\{[^{}]*\}\})|(?<tag><\/?[a-z][\w:-]*|<!doctype)|(?<end>\/?>)/gi;
const INSIDE = /(?<variable>\{\{[^{}]*\}\})|(?<string>"[^"]*(?:"|$)|'[^']*(?:'|$))|(?<tag>\/?>)|(?<name>[^\s"'<>/={}]+)/g;

/** The colours of HTML with variables. It only needs to look right: the text of the tokens is always the same text. */
export function highlightHtml(html: string): Token[] {
    const tokens: Token[] = [];
    const add = (kind: TokenKind, text: string) => { if (text) tokens.push({ kind, text }); };
    let position = 0;
    while (position < html.length) {
        PARTS.lastIndex = position;
        const match = PARTS.exec(html);
        if (!match) break;
        const { comment, variable, tag } = match.groups ?? {};
        add('text', html.slice(position, match.index));
        position = match.index + match[0].length;
        if (comment) add('comment', comment);
        else if (variable) add('variable', variable);
        else if (!tag) add('text', match[0]);
        else {
            add('tag', tag);
            position = readAttributes(html, position, add);
        }
    }
    add('text', html.slice(position));
    return tokens;
}

/** @returns Where the tag ends. */
function readAttributes(html: string, start: number, add: (kind: TokenKind, text: string) => void): number {
    let position = start;
    INSIDE.lastIndex = position;
    for (let match = INSIDE.exec(html); match; match = INSIDE.exec(html)) {
        const { variable, string, tag } = match.groups ?? {};
        const between = html.slice(position, match.index);
        // Another tag starts, so this one was never closed.
        if (between.includes('<')) break;
        add('text', between);
        position = INSIDE.lastIndex;
        add(variable ? 'variable' : string ? 'string' : tag ? 'tag' : 'name', match[0]);
        if (tag) break;
    }
    return position;
}
