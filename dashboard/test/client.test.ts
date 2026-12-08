import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { ApiClient } from '../src/api/client.ts';

afterEach(() => mock.restoreAll());

const client = () => new ApiClient({ baseUrl: '', getToken: () => undefined, onSessionEnd: () => undefined });
const answer = (body: string, status = 200) => mock.method(globalThis, 'fetch', async () => new Response(body, { status }));

test('a page in place of the answer of ThorMail is an error, also with 200', async () => {
    answer('<!doctype html><title>Home</title>');
    await assert.rejects(client().get('/api/x'), { message: 'errors.unexpected' });
    answer('{"a":1}');
    assert.deepEqual(await client().get('/api/x'), { a: 1 });
    answer('');
    assert.equal(await client().get('/api/x'), undefined, 'an empty answer is fine');
    answer('{"error":"auth.invalid"}', 400);
    await assert.rejects(client().get('/api/x'), { message: 'auth.invalid' });
});
