import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@thormail/shared/logger';
import { runMigrations } from '../../src/database/migrations.ts';
import { SuppressionList } from '../../src/suppression/suppression-list.ts';
import { createDatabase } from './helpers.ts';

const MIGRATIONS = fileURLToPath(new URL('../../database/migrations', import.meta.url));
const logger = createLogger({ service: 'test', level: 'error' });

test('the recipients that were suppressed before the update still are, once each', async () => {
    const { pool, drop } = await createDatabase();
    try {
        const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
        for (const file of (await readdir(MIGRATIONS)).filter(name => name < '074')) await cp(join(MIGRATIONS, file), join(folder, file));
        await runMigrations({ pool, logger, folder });
        await pool.query(`
            INSERT INTO global_suppression_list (email_hash, created_at)
            VALUES (sha256('old@example.com'), NOW()), (sha256('old@example.com'), NOW() - INTERVAL '1 day'), (sha256('+34600000000'), NOW())
        `);
        await runMigrations({ pool, logger, folder: MIGRATIONS });

        const list = new SuppressionList(pool);
        assert.deepEqual(await Promise.all(['Old@Example.com', '+34600000000', 'new@example.com'].map(recipient => list.has(recipient))), [true, true, false]);
        assert.equal(await list.count(), 2);

        // The date of the old ones is not known, so they are not in any day.
        assert.deepEqual(await list.days(), []);
        await list.add('new@example.com');
        await pool.query(`
            INSERT INTO suppressed_recipients (recipient_hash, added_at)
            VALUES (gen_random_uuid(), CURRENT_DATE - 3), (gen_random_uuid(), CURRENT_DATE - 3), (gen_random_uuid(), CURRENT_DATE - 30)
        `);
        const { rows: [{ today, before }] } = await pool.query("SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS today, to_char(CURRENT_DATE - 3, 'YYYY-MM-DD') AS before");
        assert.deepEqual(await list.days(), [{ date: before, count: 2 }, { date: today, count: 1 }]);
        assert.equal(await list.count(), 6);
    } finally {
        await drop();
    }
});
