import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@thormail/shared/logger';
import { runMigrations } from '../../src/database/migrations.ts';
import { Partitions } from '../../src/database/partitions.ts';
import { createDatabase } from './helpers.ts';

const DAY_MS = 86_400_000;
const logger = createLogger({ service: 'test', level: 'error' });
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

let database: Awaited<ReturnType<typeof createDatabase>>;
let partitions: Partitions;

before(async () => {
    database = await createDatabase();
    await runMigrations({ pool: database.pool, logger, folder: fileURLToPath(new URL('../../database/migrations', import.meta.url)) });
    partitions = new Partitions({ pool: database.pool, logger });
});
after(() => database?.drop());

const addJob = (scheduledAt: Date) => database.pool.query(
    "INSERT INTO email_queue (workspace_id, payload, scheduled_at) VALUES (gen_random_uuid(), '{}', $1)", [scheduledAt]
);
const countJobs = async (table = 'email_queue') => (await database.pool.query(`SELECT COUNT(*)::int AS count FROM ${table}`)).rows[0].count as number;
const counters = async () => (await database.pool.query('SELECT SUM(count_val)::int AS count FROM thormail_analytics_realtime')).rows[0].count as number;
/** The partition where a job of that moment is saved. */
async function partitionOf(time: Date): Promise<string> {
    await addJob(time);
    const { rows } = await database.pool.query('SELECT tableoid::regclass::text AS name FROM email_queue ORDER BY id DESC LIMIT 1');
    return rows[0].name;
}

test('the next days have a partition, and running it again changes nothing', async () => {
    await partitions.maintain();
    await Promise.all([partitions.maintain(), partitions.maintain()]);
    for (const days of [0, 3, 7]) assert.match(await partitionOf(inDays(days)), /^email_queue_p\d{8}$/);
});

test('an installation that never had maintenance keeps its rows and gets its partitions', async () => {
    const before = await countJobs();
    for (const days of [20, 35, 41]) await addJob(inDays(days));
    assert.equal(await countJobs('email_queue_default'), 3);
    const counted = await counters();

    await partitions.maintain(inDays(40));
    assert.equal(await countJobs('email_queue_default'), 0);
    assert.equal(await counters(), counted, 'the statistics do not count them again');
    assert.match(await partitionOf(inDays(47)), /^email_queue_p\d{8}$/);
    // Everything before the retention of 30 days is deleted, and the rows of the last days are still there.
    assert.equal(await countJobs(), 4);
    assert.ok(before >= 3);
});

test('rows without a partition between other partitions also get one', async () => {
    const total = await countJobs();
    await database.pool.query('DROP TABLE ' + await partitionOf(inDays(45)));
    for (const days of [43, 45]) await addJob(inDays(days));
    await partitions.maintain(inDays(42));
    assert.equal(await countJobs('email_queue_default'), 0);
    assert.equal(await countJobs(), total + 2);
});

test('a message for a far date waits in the default partition until its day is near', async () => {
    const total = await countJobs();
    await addJob(inDays(100));
    await partitions.maintain(inDays(43));
    assert.equal(await countJobs('email_queue_default'), 1);
    await partitions.maintain(inDays(44));
    await partitions.maintain(inDays(50));
    assert.equal(await countJobs('email_queue_default'), 1);
    assert.ok(await countJobs() <= total + 1);
    const { rows } = await database.pool.query("SELECT COUNT(*)::int AS count FROM pg_inherits WHERE inhparent = 'email_queue'::regclass");
    assert.ok(rows[0].count >= 8, 'each day has its own partition');
});

test('the retention of the settings decides what is deleted', async () => {
    await database.pool.query("UPDATE app_settings SET value = '90' WHERE key = 'retention_days'");
    const total = await countJobs();
    await partitions.maintain(inDays(125));
    assert.equal(await countJobs(), total);
    // The days 100 to 125 had no maintenance, so they share a partition until the last one is old.
    await partitions.maintain(inDays(125 + 90));
    assert.equal(await countJobs(), 1);
    await partitions.maintain(inDays(125 + 91));
    assert.equal(await countJobs(), 0);
});

for (const timeZone of ['America/Bogota', 'Asia/Kolkata']) {
    test(`an installation with the time zone ${timeZone} has no hours without a partition`, async () => {
        const local = await createDatabase();
        try {
            await local.asAdmin(`ALTER DATABASE ${local.name} SET timezone = '${timeZone}'`);
            await runMigrations({ pool: local.pool, logger, folder: fileURLToPath(new URL('../../database/migrations', import.meta.url)) });
            const localPartitions = new Partitions({ pool: local.pool, logger });
            const addHours = (days: number) => local.pool.query(`
                INSERT INTO email_queue (workspace_id, payload, scheduled_at)
                SELECT gen_random_uuid(), '{}', hour FROM generate_series(NOW(), NOW() + make_interval(days => $1), '1 hour') AS hour
            `, [days]);
            const inDefault = async () => (await local.pool.query('SELECT COUNT(*)::int AS count FROM email_queue_default')).rows[0].count;

            await addHours(20);
            assert.ok(await inDefault() > 0);
            await localPartitions.maintain(inDays(20));
            assert.equal(await inDefault(), 0);
            const { rows } = await local.pool.query("SELECT relname AS name FROM pg_class WHERE relname ~ '^email_queue_p.*_old$' AND relkind = 'r'");
            assert.equal(rows.length, 1, 'the rows of many days were not copied');

            await addHours(27);
            assert.equal(await inDefault(), 0);
        } finally {
            await local.drop();
        }
    });
}
