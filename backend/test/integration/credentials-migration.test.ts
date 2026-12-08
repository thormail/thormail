import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createCredentialsCipher, toEncryptionKey } from '@thormail/shared/credentials';
import pg from 'pg';
import { encryptAlertSettings, migrateCredentials } from '../../src/database/credentials-migration.ts';

const KEYS = { hexadecimal: 'ab'.repeat(32), '32 characters': 'k'.repeat(32), 'other text': 'my key' };
const schema = `credentials_${randomBytes(6).toString('hex')}`;
const pool = new pg.Pool({
    host: process.env.TEST_DB_HOST ?? 'localhost', user: 'thormail', password: 'thormail', database: 'postgres',
    options: `-c search_path=${schema}`
});

const encryptOldFormat = (text: string, key: string) => {
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', toEncryptionKey(key), iv);
    return `${iv.toString('hex')}:${Buffer.concat([cipher.update(text), cipher.final()]).toString('hex')}`;
};
const saved = async () => (await pool.query<{ credentials_enc: string }>('SELECT * FROM email_providers_config ORDER BY id')).rows;

before(async () => {
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query('CREATE TABLE email_providers_config (id INT PRIMARY KEY, identifier TEXT, credentials_enc TEXT)');
});
after(async () => {
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
});

for (const [name, key] of Object.entries(KEYS)) {
    test(`saved credentials keep working after the update, with a key of ${name}`, async () => {
        const credentials = JSON.stringify({ host: 'smtp.example.com', password: 'contraseña ✓' });
        await pool.query('TRUNCATE email_providers_config');
        await pool.query("INSERT INTO email_providers_config VALUES (1, 'thormail:smtp', $1), (2, 'thormail:ses', $2)",
            [encryptOldFormat(credentials, key), encryptOldFormat('{"other":1}', 'another key')]);

        assert.deepEqual(await migrateCredentials(pool, key), { converted: 1, unreadable: ['thormail:ses'] });
        const [converted, unreadable] = await saved();
        assert.equal(createCredentialsCipher(key).decrypt(converted!.credentials_enc), credentials);
        assert.match(unreadable!.credentials_enc, /^[0-9a-f]{32}:/);

        assert.equal((await migrateCredentials(pool, key)).converted, 0);
        assert.deepEqual((await saved())[0], converted);
    });
}

test('the settings of the alerts are encrypted once, and nothing is lost', async () => {
    const settings = { channels: { slack: { enabled: true, webhook_url: 'https://slack.test/secret' } } };
    await pool.query('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value JSONB)');
    assert.equal(await encryptAlertSettings(pool, 'my key'), false);
    await pool.query("INSERT INTO app_settings VALUES ('notifications_config', $1), ('retention_days', '45')", [settings]);
    assert.equal(await encryptAlertSettings(pool, 'my key'), true);
    assert.equal(await encryptAlertSettings(pool, 'my key'), false);
    const { rows: [saved] } = await pool.query("SELECT value FROM app_settings WHERE key = 'notifications_config'");
    assert.deepEqual(JSON.parse(createCredentialsCipher('my key').decrypt(saved.value)), settings);
});

test('credentials that were changed in the database are rejected', () => {
    const cipher = createCredentialsCipher(KEYS.hexadecimal);
    const parts = cipher.encrypt('{"password":"secret"}').split(':');
    const data = Buffer.from(parts[3]!, 'base64');
    data.writeUInt8(data.readUInt8(0) ^ 1, 0);
    assert.throws(() => cipher.decrypt([...parts.slice(0, 3), data.toString('base64')].join(':')));
});
