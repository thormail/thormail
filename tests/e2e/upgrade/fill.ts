// The first step, with the old version: everything that a user configures, and a message that was sent.
// The old version needs a license to connect an adapter and to send, and its license server is gone. That part is
// written in the database as the old version wrote it, and the rest goes through its own API.
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto';
import { SMTP, until } from '../test/thormail.ts';
import { type Installation, openDatabase, save, send, signIn } from './installation.ts';

const SMTP_PACKAGE = 'thormail-adapter-smtp';

/** The format of the old version: AES-256-CBC, `iv:data` in hexadecimal, with its key made as it made it. */
function encryptAsTheOldVersion(text: string): string {
    const secret = process.env.ENCRYPTION_KEY ?? '';
    const key = secret.length === 64 ? Buffer.from(secret, 'hex') : secret.length === 32 ? Buffer.from(secret, 'utf8') : scryptSync(secret, 'salt', 32);
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', key, iv);
    return `${iv.toString('hex')}:${Buffer.concat([cipher.update(text), cipher.final()]).toString('hex')}`;
}

const { workspaceId, manage } = await signIn();
const { api_key: apiKey } = await manage('GET', `/api/workspace/${workspaceId}`);
const keys = { workspaceId, apiKey: apiKey as string };
const database = openDatabase();

const { analysis } = await manage('POST', '/api/modules/analyze', { packageName: SMTP_PACKAGE, version: '1.0.6' });
await manage('POST', '/api/modules/install-final', { packageName: SMTP_PACKAGE, tempPath: analysis.tempPath });
const { modules } = await manage('GET', '/api/modules/installed') as { modules: { packageName: string; adapterKey: string }[] };
const adapter = modules.find(({ packageName }) => packageName === SMTP_PACKAGE)?.adapterKey ?? '';
assert.ok(adapter, JSON.stringify(modules));
await database.query(`
    INSERT INTO email_providers_config (workspace_id, identifier, priority, credentials_enc, is_active, monthly_quota, quota_reset_day, updated_at)
    VALUES ($1, $2, 10, $3, true, 0, 1, NOW())
`, [workspaceId, adapter, encryptAsTheOldVersion(JSON.stringify({ ...SMTP, name: 'Shop mailbox' }))]);

const { id: templateId } = await manage('POST', '/api/global-templates', {
    name: 'Welcome', subject: 'Template for {{name}}', content_html: '<p>Hello {{name}}</p>', is_active: true
});
await manage('POST', '/api/adapter-rules', {
    name: 'Partners', field_path: 'to', match_type: 'domain', match_value: 'partner.example', priority: 1, adapters: [{ adapter, priority: 100 }]
});
await manage('POST', '/api/suppression', { identifier: 'blocked@example.com' });
const alerts = await manage('GET', '/api/notifications/config');
alerts.channels.webhook = { ...alerts.channels.webhook, enabled: true, url: 'http://mailpit:8025/alerts' };
alerts.triggers.no_workers = { ...alerts.triggers.no_workers, enabled: true, channels: ['webhook'] };
await manage('PUT', '/api/notifications/config', alerts);

// A message that the old worker sent: accepted by the old backend, and finished as the old worker finished it.
const sentBefore = { subject: 'Sent before the update' };
const first = await send(keys, { to: 'before@example.com', subject: sentBefore.subject, body: '<p>Before</p>' });
assert.equal(first.status, 202, JSON.stringify(first.json));
const finished = async () => (await database.query(`
    WITH job AS (
        UPDATE email_queue SET status = 'completed', updated_at = NOW(), provider_identifier = $2, response = $3
        WHERE request_id = $1 RETURNING id, workspace_id, payload
    )
    INSERT INTO worker_logs (queue_id, workspace_id, status, provider_identifier, "to", subject, metadata)
    SELECT id, workspace_id, 'success', $2, payload->>'to', payload->>'subject', '{}' FROM job
`, [first.json.id, adapter, { id: 'old-provider-id', compiled: { subject: sentBefore.subject, body: '<p>Before</p>' } }])).rowCount;
await until('the old backend to save the message in the database', async () => await finished() === 1, 60_000);

const at = new Date(Date.now() + 3 * 60_000).toISOString();
const scheduled = { subject: 'Scheduled across the update', at };
const later = await send(keys, { to: 'later@example.com', subject: scheduled.subject, body: '<p>Later</p>', scheduledAt: at });
assert.equal(later.status, 202, JSON.stringify(later.json));

// The people of the old version: the owner, a second workspace of theirs, and the people that they added. Its license
// allowed one workspace and a few people, so they are written as the old version wrote them, with their old roles.
const { rows: [branch] } = await database.query<{ id: string }>(`
    WITH branch AS (INSERT INTO workspaces (name, api_key) VALUES ('Branch', $1) RETURNING id)
    INSERT INTO workspace_members (workspace_id, user_id, role)
    SELECT branch.id, member.user_id, 'owner' FROM branch, workspace_members AS member WHERE member.workspace_id = $2 AND member.role = 'owner'
    RETURNING workspace_id AS id
`, [randomBytes(24).toString('hex'), workspaceId]);
const branchId = branch!.id;
const people = [
    { email: 'admin@shop.example', role: 'admin', workspaceId },
    { email: 'member@shop.example', role: 'member', workspaceId },
    { email: 'branch.admin@shop.example', role: 'admin', workspaceId: branchId }
] satisfies Installation['people'];
for (const { email, role, workspaceId: place } of people) {
    await database.query(`
        WITH person AS (
            INSERT INTO users (email, password_hash) VALUES ($1, 'x') ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id
        )
        INSERT INTO workspace_members (workspace_id, user_id, role) SELECT $2, id, $3 FROM person
    `, [email, place, role]);
}

await database.end();
save({
    ...keys, adapter, templateId, branchId, people,
    sentBefore: { ...sentBefore, id: first.json.id }, scheduled: { ...scheduled, id: later.json.id }
} satisfies Omit<Installation, 'waiting'>);
console.log('The old version is configured, and it sent its first message');
