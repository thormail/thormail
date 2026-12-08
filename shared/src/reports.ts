/** The numbers that the backend calculates and the dashboard shows. */

export interface TodayReport {
    /** What an adapter tried to send. */
    total_sent: number;
    total_success: number;
    success_rate: number;
}

export interface DayReport {
    date: string;
    total_success: number;
    total_failed: number;
    total_bounced: number;
}

export interface AdapterReport {
    provider_identifier: string;
    total: number;
    success_rate: number;
}

/** The days of each range, today included. */
export const WORKLOAD_RANGES = { today: 1, week: 7, '15d': 15, month: 30 };
export type WorkloadRange = keyof typeof WORKLOAD_RANGES;

/** What arrived and what is already finished. */
export type WorkloadReport = Record<WorkloadRange, { received: number; processed: number }>;

/** Today against the average of the 7 days before. */
export interface HealthReport {
    failures_today: number;
    bounces_today: number;
    pending_today: number;
    processed_today: number;
    avg_daily_failures: number;
    avg_daily_bounces: number;
    avg_daily_processed: number;
}

/** The last 30 days. The busiest one is taken as the capacity. */
export interface CapacityReport {
    avg_daily: number;
    max_capacity: number;
    total_30d: number;
    today_volume: number;
    history: { date: string; count: number }[];
}

/** The successful messages count as completed. */
export interface QueueReport {
    pending: number;
    processing: number;
    completed: number;
    failed: number;
    discarded: number;
    bounced: number;
    suppressed: number;
    total: number;
    /** The pending ones that wait for a later day. They are in `pending` and `total` too. */
    scheduled: number;
    /** Each status of the queue, without groups. The ones without messages are not there. */
    statuses: Record<string, number>;
}
