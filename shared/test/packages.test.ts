import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { AdapterPackages } from '../src/adapters/packages.ts';
import { startNpmRegistry } from './npm-registry.ts';

let npm: Awaited<ReturnType<typeof startNpmRegistry>>;
before(async () => { npm = await startNpmRegistry(); });
after(() => npm?.close());

test('the start deletes old versions and interrupted installations, and nothing else', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'extensions-'));
    const names = ['thormail-adapter-a/1.0.0', 'thormail-adapter-a/2.0.0', '.installing-old', '.installing-now', 'other'];
    for (const name of names) await mkdir(join(folder, name), { recursive: true });
    const yesterday = new Date(Date.now() - 24 * 60 * 60_000);
    await utimes(join(folder, '.installing-old'), yesterday, yesterday);

    await new AdapterPackages(folder).removeOthers([{ packageName: 'thormail-adapter-a', version: '2.0.0' }]);
    const left = await Promise.all(names.map(name => access(join(folder, name)).then(() => name, () => undefined)));
    assert.deepEqual(left.filter(Boolean), ['thormail-adapter-a/2.0.0', '.installing-now', 'other']);
});

const ADAPTER = `class Adapter {
    static getMetadata() { return { name: 'Built' }; }
    static getConfigSchema() { return []; }
}`;

interface Layout {
    manifest: Record<string, unknown>;
    files: Record<string, string>;
}

/** The entry comes from package.json, as for any package of Node.js: an adapter written in TypeScript ships its build. */
const LAYOUTS: (Layout & { name: string })[] = [
    { name: 'main in dist', manifest: { main: './dist/index.js' }, files: { 'dist/index.js': `${ADAPTER}\nexport default Adapter;` } },
    {
        name: 'exports with import and default',
        manifest: { exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js', default: './dist/index.js' } } },
        files: { 'dist/index.js': `${ADAPTER}\nexport default Adapter;\n//# sourceMappingURL=index.js.map`, 'dist/index.js.map': '{}', 'dist/index.d.ts': 'export {};' }
    },
    { name: 'CommonJS with module.exports', manifest: { type: 'commonjs', main: './dist/index.js' }, files: { 'dist/index.js': `${ADAPTER}\nmodule.exports = Adapter;` } }
];

for (const [index, { name, manifest, files }] of LAYOUTS.entries()) {
    test(`an adapter loads from its build: ${name}`, async () => {
        const adapter = { packageName: `thormail-adapter-layout-${index}`, version: '1.0.0' };
        // The root index.js is not the entry, so loading it would fail the test.
        await npm.publish(adapter.packageName, adapter.version, "throw new Error('The root index.js was loaded');", { manifest, files });
        const packages = new AdapterPackages(await mkdtemp(join(tmpdir(), 'extensions-')));
        await packages.install(adapter, npm.url);
        assert.equal((await packages.load(adapter)).getMetadata().name, 'Built');
    });
}

test('an adapter that Node.js cannot load as a class is rejected with the reason', async () => {
    const cases: (Layout & { error: RegExp })[] = [
        // createRequire resolves the entry, so an export only for import is not found.
        { manifest: { main: undefined, exports: { '.': { import: './dist/index.js' } } }, files: { 'dist/index.js': `${ADAPTER}\nexport default Adapter;` }, error: /ERR_PACKAGE_PATH_NOT_EXPORTED|No "exports" main/ },
        // What TypeScript writes for export default when it builds CommonJS.
        { manifest: { type: 'commonjs', main: './dist/index.js' }, files: { 'dist/index.js': `${ADAPTER}\nexports.default = Adapter;` }, error: /not a class/ }
    ];
    const packages = new AdapterPackages(await mkdtemp(join(tmpdir(), 'extensions-')));
    for (const [index, { manifest, files, error }] of cases.entries()) {
        const adapter = { packageName: `thormail-adapter-wrong-${index}`, version: '1.0.0' };
        await npm.publish(adapter.packageName, adapter.version, '', { manifest, files });
        await packages.install(adapter, npm.url);
        await assert.rejects(packages.load(adapter), (thrown: Error) => error.test(`${(thrown as NodeJS.ErrnoException).code ?? ''} ${thrown.message}`));
    }
});
