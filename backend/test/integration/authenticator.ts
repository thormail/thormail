import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

/** A CBOR encoder for what an authenticator sends: maps, byte strings, text and small integers. */
function cbor(value: unknown): Buffer {
    const head = (major: number, length: number) => length < 24 ? Buffer.from([major << 5 | length])
        : length < 256 ? Buffer.from([major << 5 | 24, length]) : Buffer.from([major << 5 | 25, length >> 8, length & 255]);
    if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
    if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
    if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
    const entries = value instanceof Map ? [...value] : Object.entries(value as object);
    return Buffer.concat([head(5, entries.length), ...entries.flatMap(([key, item]) => [cbor(key), cbor(item)])]);
}

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();
const base64url = (data: Buffer) => data.toString('base64url');
const challengeOf = (options: { challenge: string }) => options.challenge;

/** A passkey on a fake device: it answers the challenges of the dashboard as a real one, with a P-256 key. */
export function createAuthenticator(origin: string) {
    const { hostname } = new URL(origin);
    const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const credentialId = randomBytes(16);
    let signCount = 0;
    const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
    const authenticatorData = (flags: number, extra: Buffer = Buffer.alloc(0)) => {
        const count = Buffer.alloc(4);
        count.writeUInt32BE(signCount);
        return Buffer.concat([sha256(hostname), Buffer.from([flags]), count, extra]);
    };

    return {
        credentialId: base64url(credentialId),
        /** The answer to `navigator.credentials.create`. */
        register(options: { challenge: string }) {
            const { x, y } = keys.publicKey.export({ format: 'jwk' });
            const coseKey = new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(x!, 'base64url')], [-3, Buffer.from(y!, 'base64url')]]);
            const idLength = Buffer.alloc(2);
            idLength.writeUInt16BE(credentialId.length);
            // User present and verified, with the data of the new credential.
            const data = authenticatorData(0x45, Buffer.concat([Buffer.alloc(16), idLength, credentialId, cbor(coseKey)]));
            return {
                id: base64url(credentialId), rawId: base64url(credentialId), type: 'public-key', clientExtensionResults: {},
                response: {
                    clientDataJSON: base64url(clientData('webauthn.create', challengeOf(options))),
                    attestationObject: base64url(cbor({ fmt: 'none', attStmt: {}, authData: data })),
                    transports: ['internal']
                }
            };
        },
        /** The answer to `navigator.credentials.get`. */
        signIn(options: { challenge: string }, userId: string) {
            signCount++;
            const data = authenticatorData(0x05);
            const client = clientData('webauthn.get', challengeOf(options));
            return {
                id: base64url(credentialId), rawId: base64url(credentialId), type: 'public-key', clientExtensionResults: {},
                response: {
                    clientDataJSON: base64url(client),
                    authenticatorData: base64url(data),
                    signature: base64url(sign('sha256', Buffer.concat([data, sha256(client)]), keys.privateKey)),
                    userHandle: base64url(Buffer.from(userId))
                }
            };
        }
    };
}
