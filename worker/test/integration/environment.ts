import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createCredentialsCipher } from '@thormail/shared/credentials';
import pg from 'pg';
import { startNpmRegistry } from '../../../shared/test/npm-registry.ts';

const ENCRYPTION_KEY = 'a'.repeat(64);
const SERVER = { host: process.env.TEST_DB_HOST ?? 'localhost', port: 5432, user: 'thormail', password: 'thormail' };
const MIGRATIONS = process.env.TEST_MIGRATIONS_PATH
    ?? fileURLToPath(new URL('../../../backend/database/migrations', import.meta.url));

/** An adapter that writes each call in a file and answers what its configuration says. */
const FAKE_ADAPTER = `
import { appendFileSync } from 'node:fs';
export default class {
    static getMetadata() { return { name: 'Fake' TYPE }; }
    static getConfigSchema() { return []; }
    constructor(config) { this.config = config; }
    async sendMail(message) {
        const { file, name, answer, delayMs } = this.config;
        message.data.anything;
        appendFileSync(file, JSON.stringify({ name, message, pid: process.pid }) + '\\n');
        if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
        if (answer === 'throw') throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
        return answer ?? { success: true, id: name + '-' + message.idempotencyKey };
    }
}`;

export interface JobRow {
    id: string;
    status: string;
    attempts: number;
    provider_identifier: string | null;
    message_id_hash: string | null;
    response: { id: string | null; compiled: { subject?: string; body?: string } | null } | null;
    delay: number;
}

export interface SentMessage {
    name: string;
    pid: number;
    message: { to: string; subject?: string; body?: string; data: unknown; idempotencyKey: string };
}

export async function createEnvironment() {
    const database = `worker_${randomBytes(6).toString('hex')}`;
    const admin = new pg.Client({ ...SERVER, database: 'postgres' });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${database}`);
    const db = new pg.Pool({ ...SERVER, database });
    db.on('error', () => undefined); // Dropping the database at the end can cut a connection that is closing.
    for (const file of (await readdir(MIGRATIONS)).filter(name => name.endsWith('.sql')).sort()) {
        await db.query(await readFile(join(MIGRATIONS, file), 'utf8'));
    }

    const folder = await mkdtemp(join(tmpdir(), 'worker-'));
    const sentFile = join(folder, 'sent.jsonl');
    await writeFile(sentFile, '');
    const npm = await startNpmRegistry();
    const installAdapter = async (name: string, version: string, code: string) => {
        await npm.publish(`thormail-adapter-${name}`, version, code);
        await db.query(`
            INSERT INTO installed_modules (package_name, version, adapter_key, metadata) VALUES ($1, $2, $3, '{}')
            ON CONFLICT (package_name) DO UPDATE SET version = EXCLUDED.version, status = 'active'
        `, [`thormail-adapter-${name}`, version, `test:${name}`]);
    };
    await installAdapter('fake', '1.0.0', FAKE_ADAPTER.replace('TYPE', ''));
    await installAdapter('sms', '1.0.0', FAKE_ADAPTER.replace('TYPE', ", type: 'SMS'"));

    const cipher = createCredentialsCipher(ENCRYPTION_KEY);
    const workers: { stop: () => Promise<number | null>; output: () => string }[] = [];

    return {
        db,
        installAdapter,

        async createWorkspace(): Promise<string> {
            const { rows } = await db.query<{ id: string }>(
                'INSERT INTO workspaces (name, api_key) VALUES ($1, $2) RETURNING id', ['Test', randomUUID()]
            );
            return rows[0]!.id;
        },

        async configure(workspaceId: string, identifier: string, {
            priority = 1, quota = 0, health = 100, ...config
        }: { priority?: number; quota?: number; health?: number; answer?: unknown; delayMs?: number } = {}) {
            await db.query(`
                INSERT INTO email_providers_config (workspace_id, identifier, priority, monthly_quota, health_score, credentials_enc)
                VALUES ($1, $2, $3, $4, $5, $6)
            `, [workspaceId, identifier, priority, quota, health,
                cipher.encrypt(JSON.stringify({ ...config, name: identifier, file: sentFile }))]);
        },

        async enqueue(workspaceId: string, payload: object = {}, adapter: string | null = null): Promise<string> {
            const { rows } = await db.query<{ id: string }>(`
                INSERT INTO email_queue (workspace_id, payload, provider_identifier) VALUES ($1, $2, $3) RETURNING id
            `, [workspaceId, { to: 'user@example.com', subject: 'Hello', body: 'Text', ...payload }, adapter]);
            return rows[0]!.id;
        },

        async job(id: string): Promise<JobRow> {
            const { rows } = await db.query<JobRow>(`
                SELECT id, status, attempts, provider_identifier, message_id_hash, response,
                       EXTRACT(EPOCH FROM scheduled_at - NOW())::float8 AS delay
                FROM email_queue WHERE id = $1
            `, [id]);
            return rows[0]!;
        },

        async events(id: string): Promise<{ status: string; provider_identifier: string | null; is_success: string | null }[]> {
            await sleep(1_500); // The history is saved every second.
            const { rows } = await db.query(
                "SELECT status, provider_identifier, metadata->>'is_success' AS is_success FROM worker_logs WHERE queue_id = $1 ORDER BY created_at, id", [id]
            );
            return rows;
        },

        async sent(): Promise<SentMessage[]> {
            return (await readFile(sentFile, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as SentMessage);
        },

        /** Logs of all the workers. */
        output: () => workers.map(worker => worker.output()).join('\n'),

        /** Waits until the condition is true, or fails with the output of the workers. */
        async until(condition: () => Promise<boolean>, timeoutMs = 20_000): Promise<void> {
            const deadline = Date.now() + timeoutMs;
            while (!await condition()) {
                if (Date.now() > deadline) {
                    throw new Error(`Not reached in time. Workers:\n${workers.map(worker => worker.output()).join('\n')}`);
                }
                await sleep(100);
            }
        },

        startWorker(env: Record<string, string> = {}, args: string[] = []) {
            let output = '';
            const child = spawn(process.execPath, ['src/index.ts', ...args], {
                cwd: new URL('../..', import.meta.url),
                env: {
                    PATH: process.env.PATH, HOME: process.env.HOME,
                    DB_HOST: SERVER.host, DB_USER: SERVER.user, DB_PASSWORD: SERVER.password, DB_NAME: database,
                    ENCRYPTION_KEY, EXTENSIONS_PATH: join(folder, 'extensions'), NPM_REGISTRY: npm.url, ...env
                }
            });
            child.stdout.on('data', chunk => { output += chunk; });
            child.stderr.on('data', chunk => { output += chunk; });
            const closed = new Promise<number | null>(resolve => child.once('close', resolve));
            const worker = {
                output: () => output,
                closed,
                stop: () => { child.kill('SIGTERM'); return closed; },
                /** As when the server loses power: nothing is finished or returned. */
                kill: () => { child.kill('SIGKILL'); return closed; }
            };
            workers.push(worker);
            return worker;
        },

        async close(): Promise<void> {
            await Promise.all(workers.map(worker => worker.stop()));
            npm.close();
            await db.end();
            await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
            await admin.end();
        }
    };
}
