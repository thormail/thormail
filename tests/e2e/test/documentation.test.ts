import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const ROOT = process.env.REPOSITORY ?? '/repository';
const FOLDERS = ['docs', 'docker', 'backend', 'worker', 'dashboard', 'shared', 'tests'];

const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const isDocument = (file: string) => file.endsWith('.md') && !file.includes('node_modules');
const documents = [
    ...readdirSync(ROOT).filter(isDocument),
    ...FOLDERS.flatMap(folder => readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' }).filter(isDocument).map(file => join(folder, file)))
];

/** The titles of a document, as GitHub writes them in an address. */
const anchorsOf = (file: string) => new Set([...read(file).replace(/```.*?```/gs, '').matchAll(/^#+ (.+)$/gm)]
    .map(([, title = '']) => title.trim().toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu, '').replaceAll(' ', '-')));

function isBroken(file: string, link: string): boolean {
    const [path = '', anchor] = link.split('#');
    const target = path ? join(dirname(file), path) : file;
    return !existsSync(join(ROOT, target)) || (anchor !== undefined && !anchorsOf(target).has(anchor));
}

test('every link of the documentation goes to something that exists', () => {
    const broken = documents.flatMap(file => [...read(file).matchAll(/(?:\]\(|src(?:set)?=")([^)"\s]+)/g)]
        .map(([, link = '']) => link).filter(link => !/^https?:/.test(link) && isBroken(file, link)).map(link => `${file}: ${link}`));
    assert.ok(documents.length > 20);
    assert.deepEqual(broken, []);
});

test('the example of the guide checks the signature that the workers make', async () => {
    const blocks = [...read('docs/guides/api/send-messages.md').matchAll(/```js\n(.*?)```/gs)].map(([, code = '']) => code);
    const code = blocks.find(block => block.includes('function isFromThorMail')) ?? '';
    const file = join(await mkdtemp(join(tmpdir(), 'signature-')), 'example.mjs');
    await writeFile(file, code);
    const { isFromThorMail } = await import(file) as { isFromThorMail: (body: Buffer, signature: string | undefined, apiKey: string) => boolean };
    const { signBody } = await import(join(ROOT, 'worker/src/webhooks/signature.ts')) as { signBody: (body: string, apiKey: string, now?: number) => string };
    const body = '{"events":["ñ"]}';
    const check = (signature: string | undefined, { content = body, key = 'key' } = {}) => isFromThorMail(Buffer.from(content), signature, key);
    assert.equal(check(signBody(body, 'key')), true);
    const wrong = [check(signBody(body, 'other')), check(signBody(body, 'key'), { content: `${body} ` }), check(signBody(body, 'key', Date.now() - 600_000)), check(undefined), check('t=1,v1=a')];
    assert.deepEqual(wrong, [false, false, false, false, false]);
});

test('the example of the guide for adapters passes its own tests', async () => {
    const guide = read('docs/guides/adapters/write-an-adapter.md');
    const blocks = (language: string) => [...guide.matchAll(new RegExp(`\`\`\`${language}\\n(.*?)\`\`\``, 'gs'))].map(([, code = '']) => code);
    const [manifest = ''] = blocks('json');
    const [adapter = '', tests = ''] = blocks('js');
    const folder = await mkdtemp(join(tmpdir(), 'example-'));
    for (const [file, content] of Object.entries({ 'package.json': manifest, 'index.js': adapter, 'index.test.js': tests })) await writeFile(join(folder, file), content);
    // Without this variable, Node.js thinks that it is a part of these tests and does not say the result.
    const { NODE_TEST_CONTEXT: _, ...environment } = process.env;
    const { stdout } = await promisify(execFile)(process.execPath, ['--test'], { cwd: folder, env: environment });
    assert.match(stdout, /pass 2\b/);
});
