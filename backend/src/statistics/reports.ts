import {
    type AdapterReport, type CapacityReport, type DayReport, type HealthReport, type QueueReport, type TodayReport, WORKLOAD_RANGES,
    type WorkloadRange, type WorkloadReport
} from '@thormail/shared/reports';
import type { DailyCount } from './daily-counts.ts';

const SUCCESS = new Set(['completed', 'delivered', 'opened', 'clicked']);
const BOUNCED = new Set(['bounced', 'rejected', 'complained']);
const WAITING = new Set(['pending', 'processing']);

/** The adapter of the messages that no adapter has taken yet. */
const UNASSIGNED = 'unassigned';

type Filter = (count: DailyCount) => boolean;

const isSuccess: Filter = ({ status }) => SUCCESS.has(status);
const isBounced: Filter = ({ status }) => BOUNCED.has(status);
const isFailed: Filter = ({ status }) => status === 'failed';
const isWaiting: Filter = ({ status }) => WAITING.has(status);
const isDiscarded: Filter = ({ status }) => status === 'discarded';
const isToday: Filter = ({ daysAgo }) => daysAgo === 0;
const isFinished: Filter = count => !isWaiting(count);
/** An adapter tried to send it. The discarded and the suppressed messages never reach one. */
const isAttempted: Filter = count => isFinished(count) && !isDiscarded(count) && count.status !== 'suppressed';

const total = (counts: DailyCount[], ...filters: Filter[]) =>
    counts.reduce((sum, count) => filters.every(filter => filter(count)) ? sum + count.count : sum, 0);

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));
const percentage = (part: number, whole: number, { decimals = 2, empty = 0 } = {}) => whole > 0 ? round(part / whole * 100, decimals) : empty;

function groupBy(counts: DailyCount[], field: 'date' | 'adapter'): [string, DailyCount[]][] {
    const groups = new Map<string, DailyCount[]>();
    for (const count of counts) groups.set(count[field], [...groups.get(count[field]) ?? [], count]);
    return [...groups];
}

export const byDay = (counts: DailyCount[]): DayReport[] => groupBy(counts, 'date').map(([date, day]) => ({
    date,
    total_success: total(day, isSuccess),
    total_failed: total(day, isFailed),
    total_bounced: total(day, isBounced)
}));

export function ofToday(counts: DailyCount[]): TodayReport {
    const today = counts.filter(isToday);
    return {
        total_sent: total(today, isAttempted),
        total_success: total(today, isSuccess),
        success_rate: percentage(total(today, isSuccess), total(today, isAttempted), { empty: 100 })
    };
}

export const byAdapter = (counts: DailyCount[]): AdapterReport[] => groupBy(counts.filter(({ adapter }) => adapter !== UNASSIGNED), 'adapter')
    .map(([adapter, own]) => ({
        provider_identifier: adapter,
        total: total(own),
        success_rate: percentage(total(own, isSuccess), total(own), { empty: 100 })
    }))
    .sort((a, b) => b.total - a.total);

export function ofWorkload(counts: DailyCount[]): WorkloadReport {
    const ofRange = (range: WorkloadRange) => {
        const inRange: Filter = ({ daysAgo }) => daysAgo < WORKLOAD_RANGES[range];
        return { received: total(counts, inRange), processed: total(counts, inRange, isFinished) };
    };
    return { today: ofRange('today'), week: ofRange('week'), '15d': ofRange('15d'), month: ofRange('month') };
}

export function ofHealth(counts: DailyCount[]): HealthReport {
    const isWeekBefore: Filter = ({ daysAgo }) => daysAgo >= 1 && daysAgo <= 7;
    const average = (...filters: Filter[]) => round(total(counts, isWeekBefore, ...filters) / 7, 2);
    return {
        failures_today: total(counts, isToday, isFailed),
        bounces_today: total(counts, isToday, isBounced),
        pending_today: total(counts, isToday, isWaiting),
        processed_today: total(counts, isToday, isAttempted),
        avg_daily_failures: average(isFailed),
        avg_daily_bounces: average(isBounced),
        avg_daily_processed: average(isAttempted)
    };
}

export function ofCapacity(counts: DailyCount[]): CapacityReport {
    const history = groupBy(counts.filter(isSuccess), 'date').map(([date, day]) => ({ date, count: total(day) }));
    const sent = total(counts, isSuccess);
    return {
        avg_daily: history.length > 0 ? Math.round(sent / history.length) : 0,
        max_capacity: Math.max(0, ...history.map(({ count }) => count)),
        total_30d: sent,
        today_volume: total(counts, isSuccess, isToday),
        history
    };
}

export function ofQueue(counts: DailyCount[]): QueueReport {
    const groups = {
        pending: total(counts, ({ status }) => status === 'pending'),
        processing: total(counts, ({ status }) => status === 'processing'),
        completed: total(counts, isSuccess),
        failed: total(counts, isFailed),
        discarded: total(counts, isDiscarded),
        bounced: total(counts, isBounced),
        suppressed: total(counts, ({ status }) => status === 'suppressed')
    };
    return {
        ...groups,
        total: Object.values(groups).reduce((sum, count) => sum + count, 0),
        scheduled: total(counts, ({ status, daysAgo }) => status === 'pending' && daysAgo < 0),
        statuses: Object.fromEntries([...new Set(counts.map(({ status }) => status))].map(name => [name, total(counts, ({ status }) => status === name)]))
    };
}
