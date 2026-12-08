import assert from 'node:assert/strict';
import { ALL_PERMISSIONS, type Permission, PRESET_PERMISSIONS } from '@thormail/shared/permissions';
import { accessOf } from '../src/session/access.ts';
import { test } from 'node:test';
import { fillDays, roundUp } from '../src/messages/days.ts';
import type { HealthReport } from '@thormail/shared/reports';
import { minutesLeft, ofNow, rateHealth, systemState } from '../src/screens/home/reports.ts';
import { canOpen, findScreen, menuFor } from '../src/shell/screens.ts';

const QUIET: HealthReport = {
    failures_today: 0, bounces_today: 0, pending_today: 0, processed_today: 100, avg_daily_failures: 0, avg_daily_bounces: 0, avg_daily_processed: 100
};

for (const [change, level] of [
    [{}, 'ok'], [{ processed_today: 0 }, 'ok'], [{ failures_today: 5 }, 'warning'], [{ failures_today: 10 }, 'critical'],
    [{ bounces_today: 3 }, 'warning'], [{ bounces_today: 8, failures_today: 5 }, 'critical'],
    [{ pending_today: 50 }, 'warning'], [{ pending_today: 100 }, 'critical'],
    // The first messages of the day are not a problem.
    [{ processed_today: 0, pending_today: 10 }, 'ok']
] as const) {
    test(`the health with ${JSON.stringify(change)} is ${level}`, () => assert.equal(rateHealth({ ...QUIET, ...change }).level, level));
}

test('the most urgent thing is the state of the system', () => {
    const states = [[0, 5, 'critical'], [0, 0, 'ok'], [2, 5, 'critical'], [2, 5, 'warning'], [2, 5, 'ok'], [2, 0, 'ok']] as const;
    assert.deepEqual(states.map(([workers, waiting, health]) => systemState({ workers, waiting, health })),
        ['stopped', 'no_workers', 'critical', 'warning', 'sending', 'ok']);
});

test('the top of a chart is easy to read', () => {
    assert.deepEqual([0, 1, 3, 10, 18_701, 51_000].map(roundUp), [1, 1, 5, 10, 20_000, 100_000]);
});

test('the time left needs somebody who sends', () => {
    const queue = { pending: 5, processing: 0, completed: 2, failed: 0, discarded: 0, bounced: 0, suppressed: 0, total: 7, scheduled: 5, statuses: { pending: 5, completed: 2 } };
    assert.deepEqual([ofNow(queue).pending, ofNow(queue).total], [0, 2], 'the ones for a later day do not wait');
    assert.equal(minutesLeft({ pending: 90, processing: 10 }, 50), 2);
    assert.equal(minutesLeft({ pending: 90, processing: 10 }, 0), undefined);
});

test('the days without messages are in the chart, also when the database is in the next day', () => {
    const days = fillDays([{ date: '2026-12-08', count: 3 }], 3, new Date('2026-12-07T23:00:00Z'), { count: 0 });
    assert.deepEqual(days.map(({ date, count }) => [date, count]), [['2026-12-06', 0], ['2026-12-07', 0], ['2026-12-08', 3]]);
    assert.equal(fillDays<{ date: string }>([], 7, new Date('2026-03-01T00:00:00Z'), {})[0]?.date, '2026-02-23');
});

test('each role sees the screens of its permissions, and an inner address belongs to the closest one', () => {
    const access = (permissions: readonly Permission[], isOwner = false) => accessOf({ permissions, isOwner });
    assert.deepEqual(menuFor(access(PRESET_PERMISSIONS.member)).map(({ path }) => path), ['/', '/queue', '/workers', '/developers']);
    assert.equal(menuFor(access(PRESET_PERMISSIONS.manager)).some(({ path }) => path === '/users'), false);
    assert.equal(menuFor(access(PRESET_PERMISSIONS.admin)).some(({ path }) => path === '/users'), true);
    const owner = access(ALL_PERMISSIONS, true);
    assert.equal(findScreen(menuFor(owner), '/adapters/rules/12')?.path, '/adapters/rules');
    assert.equal(findScreen(menuFor(owner), '/adapters')?.path, '/adapters');
    assert.equal(findScreen(menuFor(owner), '/nothing'), undefined);

    const rulesOnly = menuFor(access(['rules.view']));
    assert.deepEqual(rulesOnly.map(({ path, screens }) => [path, screens?.map(screen => screen.path)]), [['/adapters/rules', ['/adapters/rules']]], 'the group opens its only screen');
    assert.equal(canOpen(access(['rules.view']), '/adapters'), false);
    assert.equal(canOpen(access([]), '/settings'), false);
    assert.equal(canOpen(access([], true), '/settings'), true, 'an installation admin manages the settings of the system');
});
