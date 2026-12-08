import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@thormail/shared/logger';
import { PRESET_PERMISSIONS, PRESETS } from '@thormail/shared/permissions';
import type pg from 'pg';
import { runMigrations } from '../../src/database/migrations.ts';
import { createDatabase } from './helpers.ts';

const MIGRATIONS = fileURLToPath(new URL('../../database/migrations', import.meta.url));
const logger = createLogger({ service: 'test', level: 'error' });

type OldRole = 'owner' | 'admin' | 'member';
interface Person { email: string; status?: 'active' | 'suspended'; in: [workspace: string, role: OldRole][] }

/** An installation of the older versions, with its workspaces in order of creation, updated to this version. */
async function upgrade(workspaces: string[], people: Person[], check: (pool: pg.Pool) => Promise<void>): Promise<void> {
    const { pool, drop } = await createDatabase();
    try {
        const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
        for (const file of (await readdir(MIGRATIONS)).filter(name => name < '081')) await cp(join(MIGRATIONS, file), join(folder, file));
        await runMigrations({ pool, logger, folder });
        for (const [index, name] of workspaces.entries()) {
            await pool.query("INSERT INTO workspaces (name, api_key, created_at) VALUES ($1, $1, NOW() - make_interval(days => 100 - $2))", [name, index]);
        }
        for (const [index, person] of people.entries()) {
            await pool.query("INSERT INTO users (email, password_hash, status, created_at) VALUES ($1, 'x', $2, NOW() - make_interval(days => 100 - $3))", [person.email, person.status ?? 'active', index]);
            for (const [workspace, role] of person.in) {
                await pool.query(`
                    INSERT INTO workspace_members (workspace_id, user_id, role)
                    SELECT workspaces.id, users.id, $3 FROM workspaces, users WHERE workspaces.name = $1 AND users.email = $2
                `, [workspace, person.email, role]);
            }
        }
        await runMigrations({ pool, logger, folder: MIGRATIONS });
        await check(pool);
    } finally {
        await drop();
    }
}

const ownerOf = async (pool: pg.Pool) => (await pool.query<{ email: string; status: string }>('SELECT email, status FROM users WHERE is_owner')).rows;
const rolesOf = async (pool: pg.Pool) => (await pool.query<{ email: string; workspace: string; preset: string }>(`
    SELECT users.email, workspaces.name AS workspace, role.preset
    FROM workspace_members AS member
    JOIN users ON users.id = member.user_id JOIN workspaces ON workspaces.id = member.workspace_id
    JOIN workspace_roles AS role ON role.id = member.role_id
    ORDER BY 1, 2
`)).rows.map(({ email, workspace, preset }) => `${email} ${workspace} ${preset}`);

test('the person who installed it owns it, and everybody keeps what they could do in each workspace', () => upgrade(['Shop', 'Branch'], [
    { email: 'founder@x', in: [['Shop', 'owner'], ['Branch', 'owner']] },
    { email: 'partner@x', in: [['Branch', 'owner']] },
    { email: 'helper@x', in: [['Shop', 'admin'], ['Branch', 'member']] },
    { email: 'reader@x', in: [['Shop', 'member']] }
], async pool => {
    assert.deepEqual(await ownerOf(pool), [{ email: 'founder@x', status: 'active' }]);
    assert.deepEqual(await rolesOf(pool), [
        'helper@x Branch member', 'helper@x Shop manager', 'partner@x Branch admin', 'reader@x Shop member'
    ], 'the owner is in no workspace, and can do everything in all of them');
    const { rows } = await pool.query<{ preset: string; permissions: string[] }>('SELECT DISTINCT preset, permissions FROM workspace_roles ORDER BY preset');
    assert.deepEqual(rows.map(({ preset, permissions }) => [preset, permissions]), [...PRESETS].sort().map(preset => [preset, [...PRESET_PERMISSIONS[preset]]]),
        'the default roles of the update are the same as the ones of a new workspace');
}));

test('without an owner in the first workspace, the installation still gets an active owner', async () => {
    await upgrade(['Shop', 'Branch'], [
        { email: 'admin@x', in: [['Shop', 'admin']] },
        { email: 'other-owner@x', in: [['Branch', 'owner']] }
    ], async pool => assert.deepEqual(await ownerOf(pool), [{ email: 'other-owner@x', status: 'active' }]));

    await upgrade(['Shop'], [
        { email: 'blocked-owner@x', status: 'suspended', in: [['Shop', 'owner']] },
        { email: 'admin@x', in: [['Shop', 'admin']] }
    ], async pool => assert.deepEqual(await ownerOf(pool), [{ email: 'admin@x', status: 'active' }], 'an active person goes first'));

    await upgrade(['Shop'], [{ email: 'only@x', status: 'suspended', in: [['Shop', 'owner']] }],
        async pool => assert.deepEqual(await ownerOf(pool), [{ email: 'only@x', status: 'active' }], 'and the owner can always enter'));
});

test('somebody in no workspace waits to be added again, and a block made on purpose stays', () => upgrade(['Shop'], [
    { email: 'owner@x', in: [['Shop', 'owner']] },
    { email: 'removed@x', status: 'suspended', in: [] },
    { email: 'blocked@x', status: 'suspended', in: [['Shop', 'member']] }
], async pool => {
    const { rows } = await pool.query<{ email: string; status: string }>("SELECT email, status FROM users WHERE NOT is_owner ORDER BY email");
    assert.deepEqual(rows, [{ email: 'blocked@x', status: 'suspended' }, { email: 'removed@x', status: 'inactive' }]);
}));
