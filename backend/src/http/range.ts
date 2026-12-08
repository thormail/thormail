import type { Request } from 'express';

/**
 * How many days before today are in each range. 7 days are today and the 6 before, and 24 hours began yesterday.
 * The lists and the counters use the same days, so their numbers are the same.
 */
const DAYS_BEFORE: Record<string, number> = {
    today: 0, '1h': 0, '6h': 0, '12h': 0, '24h': 1, '1d': 1, '2d': 1, '3d': 2, '7d': 6, '15d': 14, '30d': 29, '90d': 89
};

/** Reads `?range=7d`. Any other value means the default. */
export function readRange({ query: { range } }: Request, defaultRange: 'today' | '24h'): { range: string; daysBefore: number } {
    const name = typeof range === 'string' && Object.hasOwn(DAYS_BEFORE, range) ? range : defaultRange;
    return { range: name, daysBefore: DAYS_BEFORE[name]! };
}

/** Reads a number of the address such as `?limit=20`. Values out of the limits become the nearest one. */
export function readCount({ query }: Request, name: string, { defaultValue, max }: { defaultValue: number; max: number }): number {
    const number = Math.trunc(Number(query[name]));
    return number ? Math.min(max, Math.max(1, number)) : defaultValue;
}
