import { createHash, randomBytes } from 'node:crypto';
import { toBase32 } from './totp.ts';

const COUNT = 10;
/** 50 bits each: with the limit of attempts, nobody guesses one. */
const BYTES = 7;

/** The same code whatever the case, the spaces or the dash that a person writes. */
export const normalizeCode = (code: string): string => code.toUpperCase().replace(/[^A-Z2-7]/g, '');

export const hashCode = (code: string): Buffer => createHash('sha256').update(normalizeCode(code)).digest();

/** New codes to show once, like `ABCDE-FGHIJ`. */
export const createRecoveryCodes = (): string[] => Array.from({ length: COUNT }, () => {
    const text = toBase32(randomBytes(BYTES)).slice(0, 10);
    return `${text.slice(0, 5)}-${text.slice(5)}`;
});
