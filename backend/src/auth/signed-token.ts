import { createHmac, timingSafeEqual } from 'node:crypto';
import { isObject, type JsonObject } from '@thormail/shared/json';

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** The only accepted one, so a token cannot choose a weaker way of signing. */
const HEADER = { alg: 'HS256', typ: 'JWT' };

const sign = (content: string, secret: string) => createHmac('sha256', secret).update(content).digest();
const now = () => Math.floor(Date.now() / 1000);

/** Creates a JSON Web Token. Anybody can read its content, but only this backend can write it. */
export function createSignedToken(claims: object, { secret, seconds }: { secret: string; seconds: number }): string {
    const issuedAt = now();
    const content = `${encode(HEADER)}.${encode({ ...claims, iat: issuedAt, exp: issuedAt + seconds })}`;
    return `${content}.${sign(content, secret).toString('base64url')}`;
}

/** Returns undefined if the token is not ours, was changed or has expired. */
export function readSignedToken(token: string, secret: string): JsonObject | undefined {
    const [header, claims, signature, ...others] = token.split('.');
    if (!header || !claims || !signature || others.length > 0) return undefined;
    const expected = sign(`${header}.${claims}`, secret);
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;

    const read = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString());
    const content = read(claims);
    if ((read(header) as { alg?: unknown } | null)?.alg !== HEADER.alg || !isObject(content)) return undefined;
    return typeof content.exp === 'number' && content.exp > now() ? content : undefined;
}
