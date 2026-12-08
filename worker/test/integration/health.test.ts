import assert from 'node:assert/strict';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createEnvironment } from './environment.ts';

let env: Awaited<ReturnType<typeof createEnvironment>>;

before(async () => { env = await createEnvironment(); });
after(() => env?.close());

test('the worker writes its alive file after each heartbeat, for the health check of its image', async () => {
    const aliveFile = join(await mkdtemp(join(tmpdir(), 'alive-')), 'worker-alive');
    const worker = env.startWorker({ ALIVE_FILE: aliveFile });
    const modified = () => stat(aliveFile).then(({ mtimeMs }) => mtimeMs, () => 0);

    await env.until(async () => await modified() > 0);
    const first = await modified();
    // The heartbeat runs every 5 seconds.
    await env.until(async () => await modified() > first);
    assert.ok(Date.now() - await modified() < 30_000);
    assert.equal((await env.db.query('SELECT 1 FROM worker_nodes')).rowCount, 1, 'the heartbeat that it marks is in the database');
    await worker.stop();
});
