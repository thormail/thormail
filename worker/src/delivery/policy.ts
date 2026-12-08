/** Rules that decide which adapter is tried first and when a message is tried again. */

const MAX_RETRY_DELAY_SECONDS = 1_800;
const MAX_JITTER_SECONDS = 10;
const UNHEALTHY_BELOW = 10;
const DEFAULT_TYPE = 'EMAIL';

interface Rankable {
    priority: number;
    /** From 0 to 100. */
    health: number;
}

/** A message or an adapter without type is email. */
export function canSend(adapterType: string | undefined, messageType: string | undefined): boolean {
    return (adapterType || DEFAULT_TYPE) === (messageType || DEFAULT_TYPE);
}

function score({ priority, health }: Rankable): number {
    return health < UNHEALTHY_BELOW ? -1 : Math.round(priority * health / 100);
}

/** Best first. The order between equal adapters is random, so they share the load. */
export function rankAdapters<T extends Rankable>(adapters: T[], random: () => number = Math.random): T[] {
    return adapters
        .map(adapter => ({ adapter, score: score(adapter), tieBreak: random() }))
        .sort((a, b) => b.score - a.score || a.tieBreak - b.tieBreak)
        .map(({ adapter }) => adapter);
}

/** The wait grows with each attempt, up to 30 minutes. */
export function retryDelaySeconds(attempt: number, maxAttempts: number, random: () => number = Math.random): number {
    const progress = Math.min(1, attempt / maxAttempts);
    return MAX_RETRY_DELAY_SECONDS * progress ** 2 + random() * MAX_JITTER_SECONDS;
}
