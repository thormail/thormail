import type { Logger } from '@thormail/shared/logger';
import type { Pool, PoolClient } from 'pg';
import { inTransaction } from '../lib/transaction.ts';

/** The tables with one partition for each day, in UTC, and the column that decides it. */
const TABLES = [{ table: 'email_queue', column: 'scheduled_at' }, { table: 'worker_logs', column: 'created_at' }, { table: 'message_words', column: 'scheduled_at' }] as const;
const DAYS_AHEAD = 7;
const DAY_MS = 86_400_000;
const LOCK_ID = 7_406_022;

export const DEFAULT_RETENTION_DAYS = 30;

interface Partition {
    name: string;
    from: Date;
    to: Date;
}

const startOfDay = (time: number) => new Date(time - time % DAY_MS);
/** For example email_queue_p20261207, or email_queue_p20261207_0500 if it does not start with the day. */
function nameOf(table: string, from: Date): string {
    const [date, time] = from.toISOString().replaceAll(/[-:]/g, '').split('T') as [string, string];
    return `${table}_p${date}${time.startsWith('0000') ? '' : `_${time.slice(0, 4)}`}`;
}

/**
 * The parts of a day without a partition. It is normally the whole day or nothing, but the first partitions of an
 * installation start at midnight in the time zone of its database, which can be in the middle of a day in UTC.
 */
function freeParts(day: number, partitions: Partition[]): { from: Date; to: Date }[] {
    const end = day + DAY_MS;
    const parts: { from: Date; to: Date }[] = [];
    let start = day;
    for (const { from, to } of partitions) { // They are in order.
        if (to.getTime() <= start || from.getTime() >= end) continue;
        if (from.getTime() > start) parts.push({ from: new Date(start), to: from });
        start = to.getTime();
    }
    if (start < end) parts.push({ from: new Date(start), to: new Date(end) });
    return parts;
}

/**
 * Creates the partitions of the next days and deletes the ones that are older than the retention.
 * A deleted partition frees its disk space at once, which deleting rows does not.
 */
export class Partitions {
    readonly #pool: Pool;
    readonly #logger: Logger;

    constructor({ pool, logger }: { pool: Pool; logger: Logger }) {
        this.#pool = pool;
        this.#logger = logger;
    }

    async maintain(now = new Date()): Promise<void> {
        for (const { table, column } of TABLES) {
            await inTransaction(this.#pool, async client => {
                // The change needs the table for itself for a moment. It must not make the messages wait behind a long query.
                // Moving the rows of a large partition can take minutes, but waiting for a lock cannot.
                await client.query("SET LOCAL lock_timeout = '10s'; SET LOCAL statement_timeout = 0; SET LOCAL timezone = 'UTC'");
                await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
                await this.#adoptDefault(client, table, column, now);
                await this.#create(client, table, column, now);
                await this.#deleteOld(client, table, now);
            });
        }
    }

    /** Also for past days with rows that have no partition, for example after some days with the backend stopped. */
    async #create(client: PoolClient, table: string, column: string, now: Date): Promise<void> {
        const end = new Date(startOfDay(now.getTime()).getTime() + (DAYS_AHEAD + 1) * DAY_MS);
        const { rows: lost } = await client.query<{ day: Date }>(
            `SELECT DISTINCT date_trunc('day', ${column}) AS day FROM ${table}_default WHERE ${column} < $1`, [end]
        );
        const withRows = new Set(lost.map(({ day }) => day.getTime()));
        const days = new Set(withRows);
        for (let ahead = 0; ahead <= DAYS_AHEAD; ahead++) days.add(startOfDay(now.getTime() + ahead * DAY_MS).getTime());

        const existing = await this.#list(client, table);
        for (const day of days) {
            for (const gap of freeParts(day, existing)) await this.#createPart(client, { table, column, ...gap, hasRows: withRows.has(day) });
        }
    }

    /** PostgreSQL does not attach a partition while the default one has rows of that time, so they move first. */
    async #createPart(client: PoolClient, { table, column, from, to, hasRows }: {
        table: string;
        column: string;
        from: Date;
        to: Date;
        hasRows: boolean;
    }): Promise<void> {
        const name = nameOf(table, from);
        const bounds = `FROM ('${from.toISOString()}') TO ('${to.toISOString()}')`;
        if (!hasRows) {
            await client.query(`CREATE TABLE ${name} PARTITION OF ${table} FOR VALUES ${bounds}`);
            return;
        }
        await client.query(`CREATE TABLE ${name} (LIKE ${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`);
        await this.#moveRows(client, { source: `${table}_default`, target: name, filter: `${column} >= $1 AND ${column} < $2`, values: [from, to] });
        await client.query(`ALTER TABLE ${table} ATTACH PARTITION ${name} FOR VALUES ${bounds}`);
    }

    /** The statistics only count what is written through the main table, so moving rows does not change them. */
    async #moveRows(client: PoolClient, { source, target, filter, values }: { source: string; target: string; filter: string; values: Date[] }): Promise<void> {
        await client.query(`WITH moved AS (DELETE FROM ${source} WHERE ${filter} RETURNING *) INSERT INTO ${target} SELECT * FROM moved`, values);
    }

    async #deleteOld(client: PoolClient, table: string, now: Date): Promise<void> {
        const { rows: [setting] } = await client.query<{ value: unknown }>("SELECT value FROM app_settings WHERE key = 'retention_days'");
        const days = Number(setting?.value) || DEFAULT_RETENTION_DAYS;
        const limit = startOfDay(now.getTime() - days * DAY_MS);
        for (const { name, to } of await this.#list(client, table)) {
            if (to > limit) continue;
            await client.query(`DROP TABLE ${name}`);
            this.#logger.info('Old partition deleted', { partition: name });
        }
    }

    /**
     * Older versions never created partitions, so the default one can have months of rows. It becomes the partition of all
     * those days without copying them, and a new table takes its place. Messages scheduled for later move to the new one.
     */
    async #adoptDefault(client: PoolClient, table: string, column: string, now: Date): Promise<void> {
        const name = `${table}_default`;
        const { rows: [oldest] } = await client.query<{ time: Date | null }>(`SELECT MIN(${column}) AS time FROM ${name}`);
        if (!oldest?.time) return;

        const { time } = oldest;
        const partitions = await this.#list(client, table);
        const previousEnd = Math.max(0, ...partitions.map(partition => partition.to.getTime()).filter(end => end <= time.getTime()));
        const from = new Date(Math.max(startOfDay(time.getTime()).getTime(), previousEnd));
        const to = new Date(startOfDay(now.getTime()).getTime() + DAY_MS);
        // With other partitions in the middle, or only one day, the rows move day by day.
        if (to.getTime() - from.getTime() <= DAY_MS || partitions.some(partition => partition.from < to && partition.to > from)) return;

        const adopted = `${nameOf(table, from)}_old`;
        await client.query(`ALTER TABLE ${table} DETACH PARTITION ${name}`);
        await client.query(`ALTER TABLE ${name} RENAME TO ${adopted}`);
        await client.query(`CREATE TABLE ${name} PARTITION OF ${table} DEFAULT`);
        await this.#moveRows(client, { source: adopted, target: name, filter: `${column} >= $1`, values: [to] });
        await client.query(`ALTER TABLE ${table} ATTACH PARTITION ${adopted} FOR VALUES FROM ('${from.toISOString()}') TO ('${to.toISOString()}')`);
        this.#logger.info('Rows without a partition have one now', { table, from, to });
    }

    async #list(client: PoolClient, table: string): Promise<Partition[]> {
        const { rows } = await client.query<{ name: string; from: Date; to: Date }>(`
            SELECT name, bounds[1]::timestamptz AS "from", bounds[2]::timestamptz AS "to"
            FROM (
                SELECT child.relname AS name,
                       regexp_match(pg_get_expr(child.relpartbound, child.oid), 'FROM \\(''(.+)''\\) TO \\(''(.+)''\\)') AS bounds
                FROM pg_inherits JOIN pg_class AS child ON child.oid = pg_inherits.inhrelid
                WHERE pg_inherits.inhparent = $1::regclass
            ) AS partitions
            WHERE bounds IS NOT NULL
            ORDER BY 2
        `, [table]);
        return rows;
    }
}
