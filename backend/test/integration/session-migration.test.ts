import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@thormail/shared/logger';
import { runMigrations } from '../../src/database/migrations.ts';
import { createDatabase } from './helpers.ts';

const MIGRATIONS = fileURLToPath(new URL('../../database/migrations', import.meta.url));
const logger = createLogger({ service: 'test', level: 'error' });

test('the open sessions of today keep working, except the ones that their user ended in the last day', async () => {
    const { pool, drop } = await createDatabase();
    try {
        const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
        for (const file of (await readdir(MIGRATIONS)).filter(name => name < '082')) await cp(join(MIGRATIONS, file), join(folder, file));
        await runMigrations({ pool, logger, folder });
        await pool.query(`
            INSERT INTO users (email, password_hash, sessions_valid_from) VALUES
                ('never@x', 'x', NULL), ('long-ago@x', 'x', NOW() - INTERVAL '3 days'), ('today@x', 'x', NOW() - INTERVAL '1 hour')
        `);
        await runMigrations({ pool, logger, folder: MIGRATIONS });
        const { rows } = await pool.query<{ email: string; session_version: number }>('SELECT email, session_version FROM users ORDER BY email');
        assert.deepEqual(rows, [{ email: 'long-ago@x', session_version: 0 }, { email: 'never@x', session_version: 0 }, { email: 'today@x', session_version: 1 }]);
    } finally {
        await drop();
    }
});
