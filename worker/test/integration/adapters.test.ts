import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createEnvironment } from './environment.ts';

const adapter = (version: string) => `
export default class {
    static getMetadata() { return { name: 'Changing' }; }
    static getConfigSchema() { return []; }
    async sendMail() { return { success: true, id: 'sent by ${version}' }; }
}`;

let env: Awaited<ReturnType<typeof createEnvironment>>;
let workspace: string;

before(async () => {
    env = await createEnvironment();
    workspace = await env.createWorkspace();
    env.startWorker();
    await env.until(async () => (await env.db.query('SELECT 1 FROM worker_nodes')).rowCount === 1);
});
after(() => env?.close());

const workerPid = async () => (await env.db.query('SELECT pid FROM worker_nodes')).rows[0].pid as number;
async function send(): Promise<string | null | undefined> {
    const id = await env.enqueue(workspace, {}, 'test:changing');
    await env.until(async () => (await env.job(id)).status === 'completed');
    return (await env.job(id)).response?.id;
}

test('an adapter is installed, updated and replaced without restarting the worker', async () => {
    const pid = await workerPid();
    await env.installAdapter('changing', '1.0.0', adapter('1.0.0'));
    await env.configure(workspace, 'test:changing');
    const loaded = (version: string) => env.until(async () => env.output().includes(`"packageName":"thormail-adapter-changing","version":"${version}"`));
    await loaded('1.0.0');
    assert.equal(await send(), 'sent by 1.0.0');

    await env.installAdapter('changing', '2.0.0', adapter('2.0.0'));
    await loaded('2.0.0');
    assert.equal(await send(), 'sent by 2.0.0');
    assert.equal(await workerPid(), pid);
});

test('a version that cannot be downloaded leaves the previous one working', async () => {
    await env.db.query("UPDATE installed_modules SET version = '9.9.9' WHERE package_name = 'thormail-adapter-changing'");
    await env.until(async () => env.output().includes('Adapter not installed, it will be tried again'));
    assert.equal(await send(), 'sent by 2.0.0');
    const { rows } = await env.db.query("SELECT status FROM installed_modules WHERE package_name = 'thormail-adapter-changing'");
    assert.equal(rows[0].status, 'active');
});

test('an adapter that cannot be loaded is disabled', async () => {
    await env.installAdapter('broken', '1.0.0', 'export default {}');
    await env.until(async () => {
        const { rows } = await env.db.query("SELECT status FROM installed_modules WHERE package_name = 'thormail-adapter-broken'");
        return rows[0].status === 'corrupted';
    });
});

test('a package name or version from the database never becomes a path or an option', async () => {
    await env.db.query(`
        INSERT INTO installed_modules (package_name, version, adapter_key, metadata)
        VALUES ('thormail-adapter-x/../../y', '1.0.0', 'x', '{}'), ('thormail-adapter-z', '--global', 'z', '{}')
    `);
    await env.until(async () => env.output().includes('Invalid adapter package name') && env.output().includes('Invalid adapter package version'));
});
