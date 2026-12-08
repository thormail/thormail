export type Trend = 'none' | 'up' | 'steady' | 'down';

const WEEK = 7;
/** A few more in a week is chance. This much more is something to look at. */
const GROWTH = 1.5;
const MIN_DIFFERENCE = 5;

const sum = (counts: number[]) => counts.reduce((total, count) => total + count, 0);

/** The recipients that entered the list, from the counts of the last days, the oldest first and today last. */
export function measureGrowth(counts: number[]) {
    const lastWeek = sum(counts.slice(-WEEK));
    const weekBefore = sum(counts.slice(-2 * WEEK, -WEEK));
    let trend: Trend = 'steady';
    if (lastWeek + weekBefore === 0) trend = 'none';
    else if (lastWeek >= weekBefore * GROWTH && lastWeek - weekBefore >= MIN_DIFFERENCE) trend = 'up';
    else if (weekBefore >= lastWeek * GROWTH && weekBefore - lastWeek >= MIN_DIFFERENCE) trend = 'down';
    return { today: counts.at(-1) ?? 0, lastWeek, weekBefore, lastMonth: sum(counts), trend };
}
