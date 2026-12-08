import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { writeSnippet } from '../src/screens/developers/snippet.ts';

const body = { to: 'ana@example.com', subject: "It's $HOME `date` \"now\"", data: { list: [1, null], yes: true, empty: {} } };
const request = { address: 'https://mail.example/v1/send', workspaceId: 'w1', body: JSON.stringify(body) };

test('the shell sends the body as it is, also with quotes', () => {
    const printed = execFileSync('sh', ['-c', `curl() { for last; do :; done; printf %s "$last"; }\n${writeSnippet('curl', request)}`], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(printed), body);
});

test('the code of JavaScript sends the same body and headers', async () => {
    const run = new Function('fetch', 'process', 'console', `return (async () => { ${writeSnippet('javascript', request)} })()`);
    let sent: { url: string; init: RequestInit } | undefined;
    await run(async (url: string, init: RequestInit) => {
        sent = { url, init };
        return Response.json({});
    }, { env: { THORMAIL_API_KEY: 'secret' } }, { log() {} });
    assert.equal(sent?.url, request.address);
    assert.deepEqual(JSON.parse(String(sent?.init.body)), body);
    assert.deepEqual(sent?.init.headers, { 'Content-Type': 'application/json', 'X-Workspace-ID': 'w1', 'X-API-Key': 'secret' });
});

test('Python has its own words for true and null', () => {
    const code = writeSnippet('python', request) ?? '';
    assert.match(code, /"yes": True/);
    assert.match(code, /None/);
    assert.doesNotMatch(code, /\b(true|null)\b/);
});

test('there is no code while the body has a mistake', () => {
    assert.equal(writeSnippet('curl', { ...request, body: '{' }), undefined);
});
