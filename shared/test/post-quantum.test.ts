import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import tls from 'node:tls';

const psk = Buffer.alloc(32, 1); // A shared key, so the test needs no certificate.
const options = { ciphers: 'TLS_AES_128_GCM_SHA256', minVersion: 'TLSv1.3' } as const;
// This server accepts nothing else, so a connection proves the key exchange.
const server = tls.createServer({ ...options, ecdhCurve: 'X25519MLKEM768', pskCallback: () => psk }, socket => socket.end('hello'));

before(async () => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
});
after(() => { server.close(); });

async function connect(clientOptions: { ecdhCurve?: string }): Promise<string> {
    const { port } = server.address() as AddressInfo;
    const client = tls.connect({
        ...options, ...clientOptions, port, host: '127.0.0.1',
        pskCallback: () => ({ psk, identity: 'test' }), checkServerIdentity: () => undefined
    });
    try {
        return String((await once(client, 'data'))[0]);
    } finally {
        client.destroy();
    }
}

// Somebody can save the traffic of today and read it when quantum computers exist. This key exchange avoids it.
test('a connection with the default settings accepts the post-quantum key exchange', async () => {
    assert.equal(await connect({}), 'hello');
    await assert.rejects(connect({ ecdhCurve: 'P-256' }));
});
