import type { HealthReport, QueueReport } from '@thormail/shared/reports';

export type HealthLevel = 'ok' | 'warning' | 'critical';

const LEVELS: HealthLevel[] = ['ok', 'warning', 'critical'];

const rate = (part: number, whole: number) => whole > 0 ? part / whole * 100 : 0;

function toLevel(value: number, { warning, critical }: { warning: number; critical: number }): HealthLevel {
    if (value >= critical) return 'critical';
    return value >= warning ? 'warning' : 'ok';
}

/** How the service works today. The worst of the three parts is the result. */
export function rateHealth(stats: HealthReport) {
    const failures = rate(stats.failures_today, stats.processed_today);
    const bounces = rate(stats.bounces_today, stats.processed_today);
    const parts = {
        failures: { value: failures, average: rate(stats.avg_daily_failures, stats.avg_daily_processed), level: toLevel(failures, { warning: 5, critical: 10 }) },
        bounces: { value: bounces, average: rate(stats.avg_daily_bounces, stats.avg_daily_processed), level: toLevel(bounces, { warning: 3, critical: 8 }) },
        // As many messages waiting as a day of work is critical, and half of them is a warning.
        pending: {
            value: stats.pending_today,
            level: toLevel(stats.pending_today / Math.max(1, stats.processed_today, stats.avg_daily_processed), { warning: 0.5, critical: 1 })
        }
    };
    const worst = Math.max(...Object.values(parts).map(({ level }) => LEVELS.indexOf(level)));
    return { level: LEVELS[worst] ?? 'ok', parts };
}

/** Without the messages that wait for a later day, because nobody has to send them now. */
export const ofNow = (queue: QueueReport): QueueReport => ({ ...queue, pending: queue.pending - queue.scheduled, total: queue.total - queue.scheduled, scheduled: 0 });

/** Minutes to finish the queue with the current speed. Undefined when nothing is being sent. */
export function minutesLeft({ pending, processing }: Pick<QueueReport, 'pending' | 'processing'>, messagesPerMinute: number): number | undefined {
    return messagesPerMinute > 0 ? (pending + processing) / messagesPerMinute : undefined;
}

export type SystemState = 'stopped' | 'no_workers' | 'critical' | 'warning' | 'sending' | 'ok';

/** The answer to "is everything fine?". The most urgent thing wins. */
export function systemState({ workers, waiting, health }: { workers: number; waiting: number; health: HealthLevel }): SystemState {
    if (workers === 0) return waiting > 0 ? 'stopped' : 'no_workers';
    if (health !== 'ok') return health;
    return waiting > 0 ? 'sending' : 'ok';
}
