import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AdapterPackages } from '../src/adapters/packages.ts';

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
