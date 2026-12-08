import { createDecipheriv } from 'node:crypto';
import { createCredentialsCipher, toEncryptionKey } from '@thormail/shared/credentials';
import type { Pool } from 'pg';
import { ALERTS_KEY } from '../alerts/alerts.ts';
import { inTransaction } from '../lib/transaction.ts';

/** AES-256-CBC, `iv:data` in hexadecimal. It did not detect changes in the saved text. */
function decryptOldFormat(encrypted: string, key: Buffer): string {
    const [iv = '', data = ''] = encrypted.split(':');
    const decipher = createDecipheriv('aes-256-cbc', key, Buffer.from(iv, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
}

/**
 * Converts the adapter credentials saved by older versions to the current encryption.
 * It runs at every start of the master and does nothing once they are converted.
 * Credentials that cannot be read with the current key stay as they are, so they can be recovered with the right key.
 */
export async function migrateCredentials(pool: Pool, encryptionKey: string): Promise<{ converted: number; unreadable: string[] }> {
    const key = toEncryptionKey(encryptionKey);
    const cipher = createCredentialsCipher(encryptionKey);
    const unreadable: string[] = [];
    let converted = 0;

    await inTransaction(pool, async client => {
        const { rows } = await client.query<{ id: string; identifier: string; credentials_enc: string }>(`
            SELECT id, identifier, credentials_enc FROM email_providers_config
            WHERE credentials_enc NOT LIKE 'v2:%'
            FOR UPDATE
        `);
        for (const row of rows) {
            let text: string;
            try {
                text = decryptOldFormat(row.credentials_enc, key);
                JSON.parse(text); // A wrong key can give text without an error.
            } catch {
                unreadable.push(row.identifier);
                continue;
            }
            await client.query('UPDATE email_providers_config SET credentials_enc = $2 WHERE id = $1', [row.id, cipher.encrypt(text)]);
            converted++;
        }
    });
    return { converted, unreadable };
}

/** Encrypts the settings of the alerts, which older versions saved as they are. @returns False if there was nothing to do. */
export async function encryptAlertSettings(pool: Pool, encryptionKey: string): Promise<boolean> {
    return inTransaction(pool, async client => {
        const { rows: [saved] } = await client.query<{ value: object }>(
            "SELECT value FROM app_settings WHERE key = $1 AND jsonb_typeof(value) = 'object' FOR UPDATE", [ALERTS_KEY]
        );
        if (!saved) return false;
        const value = createCredentialsCipher(encryptionKey).encrypt(JSON.stringify(saved.value));
        await client.query('UPDATE app_settings SET value = $2 WHERE key = $1', [ALERTS_KEY, JSON.stringify(value)]);
        return true;
    });
}
