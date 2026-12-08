import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';
import type { Permission, Preset } from '@thormail/shared/permissions';
import { createSignedToken } from '../../src/auth/signed-token.ts';
import { inTransaction } from '../../src/lib/transaction.ts';
import { createDefaultRoles } from '../../src/roles/role-store.ts';

const JWT_SECRET = 'integration-tests';
const START_TIMEOUT_MS = 60_000;
const DB = { host: process.env.TEST_DB_HOST || 'localhost', port: 5432, user: 'thormail', password: 'thormail' };

export interface Workspace {
    id: string;
    apiKey: string;
}

export interface RequestOptions {
    token?: string | undefined;
    body?: unknown;
    headers?: Record<string, string>;
}

async function freePort(): Promise<number> {
    const server = createServer().listen(0);
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    server.close();
    await once(server, 'close');
    return port;
}

/** An empty database. `asAdmin` runs commands outside it. */
export async function createDatabase() {
    const name = `test_${randomBytes(6).toString('hex')}`;
    const admin = new pg.Client({ ...DB, database: 'postgres' });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const pool = new pg.Pool({ ...DB, database: name });
    pool.on('error', () => {}); // Deleting the database closes its connections.
    return {
        name,
        pool,
        asAdmin: (sql: string) => admin.query(sql),
        async drop(): Promise<void> {
            await pool.end();
            await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
            await admin.end();
        }
    };
}

/** Starts a real backend process and waits until it answers. */
export async function startProcess(database: string, env: Record<string, string> = {}) {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    let output = '';
    const child = spawn(process.execPath, ['src/index.ts'], {
        cwd: new URL('../..', import.meta.url),
        env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            PORT: String(port),
            DB_HOST: DB.host,
            DB_USER: DB.user,
            DB_PASSWORD: DB.password,
            DB_NAME: database,
            ENCRYPTION_KEY: 'a'.repeat(64),
            JWT_SECRET,
            EMAIL: 'owner@example.com',
            EXTENSIONS_PATH: await mkdtemp(join(tmpdir(), 'extensions-')),
            ...env
        }
    });
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const closed = once(child, 'close');

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (!await fetch(`${url}/health`).then(response => response.ok, () => false)) {
        if (child.exitCode !== null || Date.now() > deadline) {
            child.kill('SIGKILL');
            throw new Error(`The backend did not start:\n${output}`);
        }
        await wait(100);
    }
    return {
        url,
        output: () => output,
        /** Returns the exit code, or null if the signal ended the process. */
        async stop(signal: NodeJS.Signals = 'SIGKILL'): Promise<number | null> {
            child.kill(signal);
            await closed;
            return child.exitCode;
        }
    };
}

/** Waits until the result is true or has a value, and returns it. Tests wait for a condition, never for a fixed time. */
export async function until<Result>(check: () => Result | Promise<Result>, describe: () => string = () => ''): Promise<NonNullable<Result>> {
    const limit = Date.now() + 10_000;
    for (;;) {
        const result = await check();
        if (result) return result;
        if (Date.now() > limit) throw new Error(`The condition was not met in time:\n${describe()}`);
        await wait(50);
    }
}

/** Starts a backend on a new database, with what most tests need. */
export async function startBackend(env?: Record<string, string>) {
    const database = await createDatabase();
    const { pool: db } = database;
    const backend = await startProcess(database.name, env).catch(async (error: unknown) => {
        await database.drop();
        throw error;
    });

    return {
        url: backend.url,
        db,

        /** A workspace with its default roles, as the backend creates one. */
        async createWorkspace(): Promise<Workspace> {
            const apiKey = randomBytes(24).toString('hex');
            return await inTransaction(db, async client => {
                const { rows: [workspace] } = await client.query<{ id: string }>(
                    "INSERT INTO workspaces (name, api_key) VALUES ('Test', $1) RETURNING id", [apiKey]
                );
                await createDefaultRoles(client, workspace!.id);
                return { id: workspace!.id, apiKey };
            });
        },

        /** Puts an existing user in the workspace with one of its default roles. */
        async addMember(workspace: Workspace, userId: string, preset: Preset): Promise<void> {
            await db.query(
                'INSERT INTO workspace_members (workspace_id, user_id, role_id) SELECT $1, $2, id FROM workspace_roles WHERE workspace_id = $1 AND preset = $3',
                [workspace.id, userId, preset]
            );
        },

        /** Gives a member another default role of the same workspace. */
        async changeRole(workspace: Workspace, userId: string, preset: Preset): Promise<void> {
            await db.query(
                'UPDATE workspace_members SET role_id = (SELECT id FROM workspace_roles WHERE workspace_id = $1 AND preset = $3) WHERE workspace_id = $1 AND user_id = $2',
                [workspace.id, userId, preset]
            );
        },

        /** A role of the workspace with these permissions. */
        async createRole(workspace: Workspace, permissions: readonly Permission[]): Promise<string> {
            const { rows: [role] } = await db.query<{ id: string }>(
                'INSERT INTO workspace_roles (workspace_id, name, permissions) VALUES ($1, $2, $3) RETURNING id', [workspace.id, randomUUID(), permissions]
            );
            return role!.id;
        },

        /** A token signed as the backend signs them, with any content. */
        signToken: (claims: object, seconds: number) => createSignedToken(claims, { secret: JWT_SECRET, seconds }),

        /** A session of the one owner of the installation, in the workspace. The owner is created the first time. */
        async createOwnerToken(workspace: Workspace): Promise<string> {
            const { rows: [owner] } = await db.query<{ id: string; email: string }>(`
                WITH created AS (
                    INSERT INTO users (email, password_hash, status, is_owner)
                    SELECT $1, 'none', 'active', true WHERE NOT EXISTS (SELECT 1 FROM users WHERE is_owner)
                    RETURNING id, email
                )
                SELECT id, email FROM created UNION ALL SELECT id, email FROM users WHERE is_owner
            `, [`${randomUUID()}@example.com`]);
            return createSignedToken({ userId: owner!.id, email: owner!.email, workspaceId: workspace.id }, { secret: JWT_SECRET, seconds: 3600 });
        },

        /** Creates a user with a default role, or another role of the workspace, and returns a session token. */
        async createUser(workspace: Workspace, role: Preset | { roleId: string }): Promise<string> {
            const email = `${randomUUID()}@example.com`;
            const { rows: [user] } = await db.query<{ id: string }>(
                "INSERT INTO users (email, password_hash, status) VALUES ($1, 'none', 'active') RETURNING id", [email]
            );
            const userId = user!.id;
            await db.query(`
                INSERT INTO workspace_members (workspace_id, user_id, role_id)
                SELECT $1, $2, id FROM workspace_roles WHERE workspace_id = $1 AND (preset = $3 OR id::text = $4)
            `, [workspace.id, userId, typeof role === 'string' ? role : null, typeof role === 'string' ? null : role.roleId]);
            return createSignedToken({ userId, email, workspaceId: workspace.id }, { secret: JWT_SECRET, seconds: 3600 });
        },

        async createJob(workspace: Workspace): Promise<string> {
            const { rows } = await db.query(`
                INSERT INTO email_queue (workspace_id, payload, status, scheduled_at)
                VALUES ($1, '{"to":"user@example.com"}', 'failed', NOW()) RETURNING id
            `, [workspace.id]);
            return rows[0].id;
        },

        async request(method: string, path: string, { token, body, headers }: RequestOptions = {}) {
            const response = await fetch(backend.url + path, {
                method,
                headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers },
                ...(body !== undefined && { body: JSON.stringify(body) })
            });
            const text = await response.text();
            // Any, because each test checks the answer it expects.
            let json: any;
            try { json = JSON.parse(text); } catch { json = undefined; }
            return { status: response.status, headers: response.headers, text, json };
        },

        /** Waits until the result is true or has a value, and returns it. A failure shows the end of the log of the backend. */
        until: <Result>(check: () => Result | Promise<Result>) => until(check, () => backend.output().slice(-3000)),

        async stop(): Promise<void> {
            await backend.stop();
            await database.drop();
        }
    };
}
