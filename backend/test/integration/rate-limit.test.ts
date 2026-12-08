import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startBackend, type Workspace } from './helpers.ts';

const LIMIT = 3;
let backend: Awaited<ReturnType<typeof startBackend>>;
let workspace: Workspace;
let other: Workspace;

before(async () => {
    backend = await startBackend({ RATE_LIMIT_PER_MINUTE: String(LIMIT) });
    [workspace, other] = await Promise.all([backend.createWorkspace(), backend.createWorkspace()]);
});
after(() => backend?.stop());

const send = (owner: Workspace, path: '/v1/send' | '/v1/send-batch' = '/v1/send') => backend.request('POST', path, {
    headers: { 'x-workspace-id': owner.id, 'x-api-key': owner.apiKey },
    body: path === '/v1/send' ? { to: 'user@example.com', subject: 'Hi', body: 'x' } : { subject: 'Hi', body: 'x', emails: [{ to: 'user@example.com' }] }
});

test('each workspace has its limit of requests per minute, with the headers of the contract', async () => {
    const answers = [];
    for (let index = 0; index <= LIMIT; index++) answers.push(await send(workspace));
    assert.deepEqual(answers.map(({ status }) => status), [202, 202, 202, 429]);
    const [first] = answers;
    assert.equal(first!.headers.get('x-ratelimit-limit'), String(LIMIT));
    assert.equal(first!.headers.get('x-ratelimit-remaining'), String(LIMIT - 1));
    assert.ok(Number(first!.headers.get('x-ratelimit-reset')) * 1000 > Date.now());
    assert.ok(Number(answers[LIMIT]!.headers.get('retry-after')) > 0);

    assert.equal((await send(other)).status, 202, 'another workspace has its own limit');
    assert.equal((await send(workspace, '/v1/send-batch')).status, 202, 'batches are counted apart');
});
