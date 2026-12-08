import { MAX_PENDING_DAYS } from '@thormail/shared/queue';
import type { TriggerName, TriggerSettings } from '@thormail/shared/alert-settings';
import type { Pool } from 'pg';
import type { WorkerList } from '../workers/worker-list.ts';
import type { Alert, Alerts } from './alerts.ts';

type Check<Name extends TriggerName> = (settings: TriggerSettings[Name], now: number) => Promise<Omit<Alert, 'trigger'>[]>;
/** The triggers that are not here are sent when something happens, such as a worker that connects. */
type CheckedTrigger = Exclude<TriggerName, 'worker_connected' | 'worker_disconnected' | 'backend_restarted'>;

interface AdapterRow {
    workspace: string;
    workspace_id: string;
    adapter: string;
}

/** As the dashboard does: 1,234.5. */
const write = (value: number) => value.toLocaleString('en', { maximumFractionDigits: 1 });
const about = ({ workspace_id: id, adapter }: AdapterRow) => `${id}:${adapter}`;
const describe = ({ workspace, adapter }: AdapterRow) => [`Adapter: ${adapter}`, `Workspace: ${workspace}`];

/** Looks for the problems that the user wants to know about. Run it every minute in one instance only. */
export class Monitor {
    readonly #pool: Pool;
    readonly #workers: WorkerList;
    readonly #alerts: Alerts;
    /** When each long situation started. */
    readonly #since = new Map<string, number>();
    #previousWaiting: number | undefined;

    constructor({ pool, workers, alerts }: { pool: Pool; workers: WorkerList; alerts: Alerts }) {
        this.#pool = pool;
        this.#workers = workers;
        this.#alerts = alerts;
    }

    async run(now = Date.now()): Promise<void> {
        const { triggers } = await this.#alerts.readSettings();
        const failures: unknown[] = [];
        for (const trigger of Object.keys(this.#checks) as CheckedTrigger[]) {
            if (!triggers[trigger].enabled) continue;
            try {
                const check = this.#checks[trigger] as Check<CheckedTrigger>;
                for (const alert of await check(triggers[trigger], now)) await this.#alerts.send({ trigger, ...alert }, now);
            } catch (error) {
                failures.push(error); // One check that fails must not hide the others.
            }
        }
        if (failures.length > 0) throw new AggregateError(failures, 'Some checks failed');
    }

    readonly #checks: { [Name in CheckedTrigger]: Check<Name> } = {
        no_workers: async ({ threshold_minutes: minutes }, now) => {
            const isEmpty = (await this.#workers.list()).length === 0;
            return this.#lasts('no_workers', isEmpty, minutes, now)
                ? [{ title: 'No workers online', lines: [`No worker has been active for ${write(minutes)} minutes. Messages are not being sent.`] }]
                : [];
        },
        no_sends_with_queue: async ({ threshold_minutes: minutes }) => {
            const { rows: [row] } = await this.#pool.query<{ waiting: number; sent: boolean }>(`
                SELECT (
                    SELECT COUNT(*)::float8 FROM email_queue
                    WHERE status = 'pending' AND scheduled_at BETWEEN NOW() - INTERVAL '${MAX_PENDING_DAYS} days' AND NOW() - make_interval(mins => $1)
                ) AS waiting, EXISTS (
                    SELECT 1 FROM worker_logs WHERE created_at > NOW() - make_interval(mins => $1) AND status = 'success'
                ) AS sent
            `, [Math.ceil(minutes)]);
            return row && row.waiting > 0 && !row.sent
                ? [{ title: 'Messages are waiting and none is sent', lines: [`No message was sent in the last ${write(minutes)} minutes.`, `Waiting for longer than that: ${write(row.waiting)}`] }]
                : [];
        },
        empty_queue: async ({ threshold_minutes: minutes }, now) =>
            this.#lasts('empty_queue', await this.#countWaiting() === 0, minutes, now)
                ? [{ title: 'The queue is empty', lines: [`There have been no messages to send for ${write(minutes)} minutes.`] }]
                : [],
        reputation_drop: async ({ threshold_percentage: threshold }) => {
            const { rows } = await this.#pool.query<AdapterRow & { health_score: number }>(`
                SELECT workspaces.name AS workspace, config.workspace_id, config.identifier AS adapter, config.health_score
                FROM email_providers_config AS config JOIN workspaces ON workspaces.id = config.workspace_id
                WHERE config.is_active AND config.health_score < $1::float8
            `, [threshold]);
            return rows.map(row => ({
                subject: about(row), title: 'The health of an adapter is low', lines: [...describe(row), `Health: ${row.health_score}%`, `Limit: ${threshold}%`]
            }));
        },
        high_failure_rate: async ({ threshold_percentage: threshold, minimum_emails: minimum }) => {
            const { rows } = await this.#pool.query<AdapterRow & { failed: number; total: number }>(`
                SELECT workspaces.name AS workspace, counts.workspace_id, counts.provider AS adapter,
                       COALESCE(SUM(count_val) FILTER (WHERE status = 'failed'), 0)::float8 AS failed, SUM(count_val)::float8 AS total
                FROM thormail_analytics_realtime AS counts JOIN workspaces ON workspaces.id = counts.workspace_id
                WHERE stat_date BETWEEN CURRENT_DATE - 1 AND CURRENT_DATE AND status NOT IN ('pending', 'processing', 'discarded')
                GROUP BY 1, 2, 3
                HAVING SUM(count_val) >= GREATEST(1, $2)
                   AND COALESCE(SUM(count_val) FILTER (WHERE status = 'failed'), 0) * 100 > $1::float8 * SUM(count_val)
            `, [threshold, minimum]);
            return rows.map(row => ({
                subject: about(row), title: 'Many messages fail',
                lines: [...describe(row), `Failed: ${write(row.failed)} of ${write(row.total)} (${(row.failed / row.total * 100).toFixed(1)}%)`, 'Check the credentials and the settings of the adapter.']
            }));
        },
        queue_backlog_growing: async ({ growth_threshold_percentage: threshold, minimum_threshold: minimum }) => {
            const waiting = await this.#countWaiting();
            const previous = this.#previousWaiting;
            this.#previousWaiting = waiting;
            if (!previous || waiting < minimum || (waiting - previous) / previous * 100 < threshold) return [];
            return [{ title: 'The queue is growing', lines: [`Waiting now: ${write(waiting)}`, `Waiting a minute ago: ${write(previous)}`, 'More concurrency or more workers may be needed.'] }];
        },
        no_active_adapters: async () => {
            const { rowCount } = await this.#pool.query('SELECT 1 FROM email_providers_config WHERE is_active LIMIT 1');
            return rowCount ? [] : [{ title: 'There are no active adapters', lines: ['No message can be sent. Turn on an adapter.'] }];
        },
        stuck_jobs: async ({ threshold_minutes: minutes, minimum_count: minimum }) => {
            const { rows: [row] } = await this.#pool.query<{ count: number }>(`
                SELECT COUNT(*)::float8 AS count FROM email_queue WHERE status = 'processing' AND locked_at < NOW() - make_interval(mins => $1)
            `, [Math.ceil(minutes)]);
            return row && row.count > 0 && row.count >= minimum
                ? [{ title: 'Some messages are stuck', lines: [`${write(row.count)} messages have been in process for more than ${write(minutes)} minutes.`] }]
                : [];
        },
        email_spike: async ({ spike_multiplier: multiplier, time_window_minutes: window, minimum_threshold: minimum }) => {
            const minutes = Math.max(1, Math.ceil(window));
            const { rows: [row] } = await this.#pool.query<{ recent: number; yesterday: number }>(`
                SELECT (
                    SELECT COUNT(*)::float8 FROM worker_logs WHERE created_at > NOW() - make_interval(mins => $1) AND status IN ('queued', 'scheduled')
                ) AS recent, (
                    SELECT COALESCE(SUM(count_val), 0)::float8 FROM thormail_analytics_realtime WHERE stat_date = CURRENT_DATE - 1
                ) AS yesterday
            `, [minutes]);
            if (!row) return [];
            const usual = Math.max(1, row.yesterday / (24 * 60 / minutes));
            return row.recent >= minimum && row.recent >= usual * multiplier
                ? [{ title: 'Unusual number of messages', lines: [`Last ${write(minutes)} minutes: ${write(row.recent)}`, `Average of yesterday: ${write(usual)}`] }]
                : [];
        },
        high_latency: async ({ threshold_ms: threshold, time_window_minutes: minutes, minimum_samples: minimum }) => {
            const { rows } = await this.#pool.query<AdapterRow & { latency: number }>(`
                SELECT workspaces.name AS workspace, metrics.workspace_id, metrics.provider_identifier AS adapter,
                       (SUM(avg_duration_ms::float8 * total_attempts) / SUM(total_attempts))::float8 AS latency
                FROM provider_health_metrics AS metrics JOIN workspaces ON workspaces.id = metrics.workspace_id
                WHERE time_bucket >= NOW() - make_interval(mins => $2) AND total_attempts > 0
                GROUP BY 1, 2, 3
                HAVING SUM(avg_duration_ms::float8 * total_attempts) > $1::float8 * SUM(total_attempts) AND SUM(total_attempts) >= $3
            `, [threshold, Math.ceil(minutes), minimum]);
            return rows.map(row => ({
                subject: about(row), title: 'An adapter is slow', lines: [...describe(row), `Average time: ${write(Math.round(row.latency))} ms`, `Limit: ${write(threshold)} ms`]
            }));
        }
    };

    /** Says if the situation has lasted for that time without a break. */
    #lasts(name: string, isHappening: boolean, minutes: number, now: number): boolean {
        if (!isHappening) {
            this.#since.delete(name);
            return false;
        }
        const start = this.#since.get(name) ?? now;
        this.#since.set(name, start);
        return now - start >= minutes * 60_000;
    }

    async #countWaiting(): Promise<number> {
        const { rows } = await this.#pool.query<{ count: number }>(`
            SELECT COUNT(*)::float8 AS count FROM email_queue
            WHERE status = 'pending' AND scheduled_at BETWEEN NOW() - INTERVAL '${MAX_PENDING_DAYS} days' AND NOW()
        `);
        return rows[0]?.count ?? 0;
    }
}
