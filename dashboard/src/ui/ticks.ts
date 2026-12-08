const MAX_TICKS = 6;

/** The marks of an axis from 0: round numbers, and the last one is never less than the largest value. */
export function chooseTicks(max: number): number[] {
    const size = 10 ** Math.floor(Math.log10(Math.max(1, max / MAX_TICKS)));
    const step = [1, 2, 5, 10].map(factor => factor * size).find(candidate => Math.ceil(max / candidate) <= MAX_TICKS) ?? 10 * size;
    return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, index) => index * step);
}
