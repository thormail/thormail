import { createHash, randomUUID } from 'node:crypto';
import { UUID } from '@thormail/shared/uuid';

const NAMESPACE = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex');

/** A UUID is used as it is, any other text always gives the same UUID (version 5), and no text gives a new one. */
export function resolveWorkerId(configuredId: string | undefined): string {
    if (!configuredId) return randomUUID();
    if (UUID.test(configuredId)) return configuredId;

    const bytes = createHash('sha1').update(NAMESPACE).update(configuredId).digest().subarray(0, 16);
    bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x50, 6);
    bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
    return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
