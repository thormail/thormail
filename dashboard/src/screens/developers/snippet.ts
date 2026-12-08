export const LANGUAGES = ['curl', 'javascript', 'python'] as const;
export type SnippetLanguage = typeof LANGUAGES[number];

interface RequestExample {
    address: string;
    workspaceId: string;
    /** JSON. */
    body: string;
}

/** The same value, as Python writes it. */
function toPython(value: unknown, indent = ''): string {
    if (value === null) return 'None';
    if (typeof value === 'boolean') return value ? 'True' : 'False';
    if (typeof value !== 'object') return JSON.stringify(value);
    const inner = `${indent}    `;
    const items = Array.isArray(value)
        ? value.map(item => toPython(item, inner))
        : Object.entries(value).map(([name, item]) => `${JSON.stringify(name)}: ${toPython(item, inner)}`);
    const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
    return items.length === 0 ? open + close : `${open}\n${items.map(item => inner + item).join(',\n')}\n${indent}${close}`;
}

const indentLines = (text: string) => text.replaceAll('\n', '\n    ');

/** The key is never in the example: code is copied to places where a secret must not be. */
const WRITERS: Record<SnippetLanguage, (request: RequestExample, body: unknown) => string> = {
    curl: ({ address, workspaceId }, body) => [
        `curl '${address}' \\`,
        `  -H 'Content-Type: application/json' \\`,
        `  -H 'X-Workspace-ID: ${workspaceId}' \\`,
        `  -H "X-API-Key: $THORMAIL_API_KEY" \\`,
        `  -d '${JSON.stringify(body, null, 2).replaceAll("'", `'\\''`)}'`
    ].join('\n'),
    javascript: ({ address, workspaceId }, body) => `const response = await fetch('${address}', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'X-Workspace-ID': '${workspaceId}',
        'X-API-Key': process.env.THORMAIL_API_KEY
    },
    body: JSON.stringify(${indentLines(JSON.stringify(body, null, 4))})
});
console.log(response.status, await response.json());`,
    python: ({ address, workspaceId }, body) => `import os
import requests

response = requests.post(
    "${address}",
    headers={
        "X-Workspace-ID": "${workspaceId}",
        "X-API-Key": os.environ["THORMAIL_API_KEY"],
    },
    json=${toPython(body, '    ')},
)
print(response.status_code, response.json())`
};

/** @returns Undefined while the body is not valid JSON. */
export function writeSnippet(language: SnippetLanguage, request: RequestExample): string | undefined {
    try {
        return WRITERS[language](request, JSON.parse(request.body));
    } catch {
        return undefined;
    }
}
