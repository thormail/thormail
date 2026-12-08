import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@thormail/shared/logger';
import { runMigrations } from '../../src/database/migrations.ts';
import { TemplateStore } from '../../src/templates/template-store.ts';
import { createDatabase } from './helpers.ts';

const MIGRATIONS = fileURLToPath(new URL('../../database/migrations', import.meta.url));
const logger = createLogger({ service: 'test', level: 'error' });

test('the templates of an installation keep their ID, are global, and the next ones continue the numbers', async () => {
    const { pool, drop } = await createDatabase();
    try {
        const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
        for (const file of (await readdir(MIGRATIONS)).filter(name => name < '079')) await cp(join(MIGRATIONS, file), join(folder, file));
        await runMigrations({ pool, logger, folder });
        const { rows: [old] } = await pool.query("INSERT INTO global_templates (name, subject, content_html) VALUES ('Old', 'Hi', '<p>Hi</p>') RETURNING id");
        await runMigrations({ pool, logger, folder: MIGRATIONS });

        const { rows: [workspace] } = await pool.query("INSERT INTO workspaces (name, api_key) VALUES ('Any', 'key') RETURNING id");
        assert.deepEqual(await new TemplateStore(pool).find(workspace.id, old.id), { subject: 'Hi', html: '<p>Hi</p>' });
        const { rows: [next] } = await pool.query("INSERT INTO templates (name) VALUES ('New') RETURNING id");
        assert.equal(next.id, old.id + 1);
        assert.equal((await pool.query("SELECT to_regclass('global_templates') AS old")).rows[0].old, null);
    } finally {
        await drop();
    }
});
