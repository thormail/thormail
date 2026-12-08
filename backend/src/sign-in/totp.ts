import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** RFC 6238 with the values that every authenticator app uses: SHA-1, 6 digits, 30 seconds. */
const STEP_SECONDS = 30;
const DIGITS = 6;
const SECRET_BYTES = 20;
/** One step before and after, for the clock of a phone that is a little wrong. */
const ALLOWED_DRIFT = 1;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function toBase32(bytes: Uint8Array): string {
    let bits = '';
    for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
    return bits.match(/.{1,5}/g)?.map(chunk => BASE32[Number.parseInt(chunk.padEnd(5, '0'), 2)]).join('') ?? '';
}

export function fromBase32(text: string): Buffer {
    const bits = [...text.toUpperCase().replace(/=+$/, '')].map(letter => {
        const index = BASE32.indexOf(letter);
        if (index < 0) throw new Error('Not base32');
        return index.toString(2).padStart(5, '0');
    }).join('');
    return Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)));
}

export const createTotpSecret = (): string => toBase32(randomBytes(SECRET_BYTES));

export const stepAt = (timeMs: number): number => Math.floor(timeMs / 1000 / STEP_SECONDS);

/** The code of one step of time. */
export function codeAt(secret: string, step: number, digits = DIGITS): string {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hash = createHmac('sha1', fromBase32(secret)).update(counter).digest();
    const offset = hash[hash.length - 1]! & 0x0f;
    const value = hash.readUInt32BE(offset) & 0x7fffffff;
    return String(value % 10 ** digits).padStart(digits, '0');
}

/** The step whose code this is, near the time given, or undefined. */
export function findStep(secret: string, code: string, timeMs: number): number | undefined {
    if (!/^\d{6}$/.test(code)) return undefined;
    const now = stepAt(timeMs);
    for (let step = now - ALLOWED_DRIFT; step <= now + ALLOWED_DRIFT; step++) {
        if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) return step;
    }
    return undefined;
}

/** The address that an authenticator app reads from the QR code. */
export const totpUri = (secret: string, account: string, issuer = 'ThorMail'): string =>
    `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
