import { createHash } from 'node:crypto';

/**
 * What the suppression list keeps of a recipient: half of its SHA-256 hash, as a UUID, which is small and fast to find.
 * Nobody can read the addresses in it. Capital letters and spaces do not matter.
 */
export function hashRecipient(recipient: string): string {
    const hash = createHash('sha256').update(recipient.trim().toLowerCase()).digest('hex');
    return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-');
}

const SUPPRESSIBLE_TYPES = new Set(['EMAIL', 'SMS']);

/** Says if the suppression list applies to this type of message. */
export const isSuppressible = (type = 'EMAIL') => SUPPRESSIBLE_TYPES.has(type);
