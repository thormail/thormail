import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const FORMAT = 'v2';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface CredentialsCipher {
    /** Returns `v2:iv:tag:data`, in base64. */
    encrypt(text: string): string;
    /** Throws if the key is wrong or the saved text was changed. */
    decrypt(encrypted: string): string;
}

/** These three forms must not change: installations already have a key in one of them. */
export function toEncryptionKey(text: string): Buffer {
    const key = text.length === 64 ? Buffer.from(text, 'hex')
        : text.length === 32 ? Buffer.from(text, 'utf8')
            : scryptSync(text, 'salt', 32);
    if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 64 hexadecimal characters');
    return key;
}

/**
 * Encrypts the adapter credentials. The backend and every worker need the same key.
 * @param encryptionKey 64 hexadecimal characters, 32 characters, or any other text.
 */
export function createCredentialsCipher(encryptionKey: string): CredentialsCipher {
    const key = toEncryptionKey(encryptionKey);
    return {
        encrypt(text) {
            const iv = randomBytes(IV_BYTES);
            const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
            const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
            return [FORMAT, ...[iv, cipher.getAuthTag(), data].map(part => part.toString('base64'))].join(':');
        },
        decrypt(encrypted) {
            const [format, iv, tag, data] = encrypted.split(':');
            if (format !== FORMAT || iv === undefined || tag === undefined || data === undefined) {
                throw new Error('The saved credentials have an unknown format');
            }
            const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64'), { authTagLength: TAG_BYTES });
            decipher.setAuthTag(Buffer.from(tag, 'base64'));
            return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
        }
    };
}
