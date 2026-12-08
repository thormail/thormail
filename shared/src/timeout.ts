/** The error of a call that took longer than its limit. */
export class TimeoutError extends Error {}

/**
 * The result of the work, or a TimeoutError after the limit. The work itself goes on: only its answer is ignored.
 * For calls to adapters and providers, which must never keep a request or a worker waiting.
 */
export async function withTimeout<Result>(work: Promise<Result>, limitMs: number, message: string): Promise<Result> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TimeoutError(message)), limitMs); });
    try {
        return await Promise.race([work, limit]);
    } finally {
        clearTimeout(timer);
    }
}
