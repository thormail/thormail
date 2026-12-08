import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueueActivity } from '../src/activity.ts';
import { createLogger } from '../src/logger.ts';

const logger = createLogger({ service: 'test', write: () => {} });

function createActivity(query = async (_sql: string, _values: unknown[]): Promise<unknown> => undefined) {
    const signals: string[][] = [];
    const activity = new QueueActivity({
        logger, delayMs: 60_000,
        database: { query: (sql, values) => { signals.push(JSON.parse(String(values[0])) as string[]); return query(sql, values); } }
    });
    return { activity, signals };
}

test('many changes are one signal, and without changes there is none', async () => {
    const { activity, signals } = createActivity();
    for (let index = 0; index < 1_000; index++) activity.mark(index % 2 ? 'a' : 'b');
    await activity.flush();
    await activity.flush();
    assert.deepEqual(signals, [['b', 'a']]);
});

test('a signal never passes the limit of PostgreSQL', async () => {
    const { activity, signals } = createActivity();
    for (let index = 0; index < 450; index++) activity.mark(String(index).padStart(36, '0'));
    await activity.flush();
    assert.equal(signals.flat().length, 450);
    assert.ok(signals.every(ids => JSON.stringify(ids).length < 8_000));
});

test('a signal that cannot be sent breaks nothing', async () => {
    const { activity } = createActivity(async () => { throw new Error('down'); });
    activity.mark('a');
    await activity.flush();
});
