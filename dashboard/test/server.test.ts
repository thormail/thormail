import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readConfig } from '../server/config.ts';
import { configurePage } from '../server/page.ts';
import { createDashboardServer } from '../server/server.ts';

const folder = await mkdtemp(join(tmpdir(), 'dashboard-'));
await mkdir(join(folder, 'assets'));
const PAGE = '<meta charset="utf-8"><script id="config" type="application/json">{"apiBase":""}</script>';
await writeFile(join(folder, 'index.html'), configurePage(PAGE, 'https://build.example.com'));
await writeFile(join(folder, 'assets/app-1.js'), 'run()');
const server = await createDashboardServer({ folder, apiBase: 'https://api.example.com' });
server.listen(0);
await once(server, 'listening');
const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(folder, { recursive: true });
});

test('every screen gets the page with the address of the API', async () => {
    for (const path of ['/', '/queue?page=2', '/index.html', '/adapters/rules/1']) {
        const response = await fetch(address + path);
        assert.equal(response.status, 200);
        assert.equal(await response.text(), configurePage(PAGE, 'https://api.example.com'));
        assert.equal(response.headers.get('cache-control'), 'no-cache');
        assert.equal(response.headers.get('x-frame-options'), 'DENY');
    }
});

test('the page has the address of the API and only lets the browser talk to it, also without the server', () => {
    const page = configurePage(PAGE, 'https://api.example.com/mail');
    assert.match(page, /\{"apiBase":"https:\/\/api\.example\.com\/mail"\}/);
    assert.match(page, /connect-src 'self' https:\/\/api\.example\.com wss:\/\/api\.example\.com;/);
    assert.match(configurePage(PAGE, ''), /connect-src 'self';/);
    assert.throws(() => configurePage('<html>', ''), /no place/);
});

test('the assets are kept by the browser, and one that does not exist is not the page', async () => {
    const asset = await fetch(`${address}/assets/app-1.js`);
    assert.equal(await asset.text(), 'run()');
    assert.match(asset.headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await fetch(`${address}/assets/app-0.js`)).status, 404);
    assert.equal((await fetch(address, { method: 'POST' })).status, 405);
});

test('the configuration has the documented defaults, and a wrong value stops the start', () => {
    assert.deepEqual(readConfig({}), { port: 3000, apiBase: '' });
    assert.deepEqual(readConfig({ PORT: '80', PUBLIC_API_URL: 'http://localhost:4000/' }), { port: 80, apiBase: 'http://localhost:4000' });
    assert.equal(readConfig({ NUXT_PUBLIC_API_BASE: 'https://old.example.com' }).apiBase, 'https://old.example.com', 'the name of the older versions still works');
    assert.equal(readConfig({ PUBLIC_API_URL: 'https://new.example.com', NUXT_PUBLIC_API_BASE: 'https://old.example.com' }).apiBase, 'https://new.example.com');
    assert.throws(() => readConfig({ PUBLIC_API_URL: 'ftp://x' }), /PUBLIC_API_URL/);
    assert.throws(() => readConfig({ PORT: 'x' }), /PORT/);
    assert.throws(() => readConfig({ NUXT_PUBLIC_API_BASE: 'javascript:alert(1)' }), /NUXT_PUBLIC_API_BASE/);
});
