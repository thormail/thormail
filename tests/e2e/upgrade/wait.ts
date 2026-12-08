// The second step, with the old version and no worker: messages that wait in the database during the update.
import assert from 'node:assert/strict';
import { until } from '../test/thormail.ts';
import { type Installation, read, save, send, status } from './installation.ts';

const MESSAGES = 20;
const installation = read() as Installation;

const waiting = await Promise.all(Array.from({ length: MESSAGES }, async (_, index) => {
    const subject = `Waiting during the update, number ${String(index + 1).padStart(2, '0')}.`;
    const answer = await send(installation, { to: `waiting-${index + 1}@example.com`, subject, body: '<p>Waiting</p>' });
    assert.equal(answer.status, 202, JSON.stringify(answer.json));
    return { id: answer.json.id as string, subject };
}));
// The old version could keep a message in Redis for a moment. The update keeps the ones that are in PostgreSQL.
for (const { id } of waiting) await until(`message ${id} in the database`, async () => (await status(installation, id)).status === 'pending', 60_000);

save({ waiting });
console.log(`${MESSAGES} messages wait in the database`);
