import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findReason, groupProblems } from '../src/messages/failure-reason.ts';
import { placePopover } from '../src/ui/place.ts';

for (const [error, reason] of [
    ['550 5.1.1 <…> User unknown', 'address'], ['Recipient address rejected: not found', 'address'],
    ['552 5.2.2 Mailbox full', 'full'], ['454 Throttling failure: Maximum sending rate exceeded', 'limit'],
    ['535 Authentication failed', 'login'], ['Invalid API key', 'login'],
    ['554 5.7.1 Message blocked by spam filter', 'spam'], ['connect ECONNREFUSED 10.0.0.1:25', 'connection'],
    ['Max retries exceeded. Last error: Greeting timeout', 'connection'], ['', 'other'], ['Strange thing', 'other']
] as const) {
    test(`"${error}" is a problem of: ${reason}`, () => assert.equal(findReason(error), reason));
}

test('different errors with the same meaning are one problem', () => {
    const groups = groupProblems([
        { message: 'Strange thing', count: 3, last_at: '2026-12-07T10:00:00Z' },
        { message: 'User unknown', count: 2, last_at: '2026-12-07T09:00:00Z' },
        { message: 'No such user', count: 4, last_at: '2026-12-07T11:00:00Z' }
    ]);
    assert.deepEqual(groups[0], { reason: 'address', count: 6, lastAt: '2026-12-07T11:00:00Z', messages: ['User unknown', 'No such user'] });
    assert.equal(groups.length, 2);
});

test('a popover goes over its element, or under it, and always inside the window', () => {
    const view = { width: 400, height: 600 };
    const size = { width: 200, height: 100 };
    assert.deepEqual(placePopover({ left: 190, top: 300, width: 20, height: 20 }, size, view), { left: 100, top: 192 });
    assert.deepEqual(placePopover({ left: 0, top: 10, width: 20, height: 20 }, size, view), { left: 8, top: 38 });
    assert.deepEqual(placePopover({ left: 390, top: 300, width: 10, height: 20 }, size, view), { left: 192, top: 192 });
});
