import type { Pool } from 'pg';

/** Of the difference with the last minute, how much the health moves when it gets worse and when it gets better. */
const FALL = 0.8;
const RISE = 0.3;
/** With this number of attempts in a minute, the move is half of the full one. */
const FEW_ATTEMPTS = 4;

/** How well each adapter works. The workers prefer the healthy ones. */
export class AdapterHealth {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    /**
     * Adds up the attempts of the last finished minute and moves the health of each adapter: fast when it fails and slowly
     * when it works again. A minute with few attempts moves it little, so one failure is not an outage.
     * Only the sends count: a bounce or a complaint is about the address, not about the adapter.
     * It can run several times in a minute, because a minute only counts once.
     */
    async update(): Promise<void> {
        await this.#pool.query(`
            WITH minute AS (
                -- The workers may need some seconds to save their history.
                SELECT date_trunc('minute', NOW() - INTERVAL '70 seconds') AS start
            ), metrics AS (
                INSERT INTO provider_health_metrics
                    (time_bucket, provider_identifier, workspace_id, total_attempts, success_count, failure_count, avg_duration_ms)
                SELECT minute.start, provider_identifier, workspace_id, COUNT(*),
                       COUNT(*) FILTER (WHERE (metadata->>'is_success')::boolean),
                       COUNT(*) FILTER (WHERE NOT (metadata->>'is_success')::boolean),
                       COALESCE(AVG(duration_ms), 0)::int
                FROM worker_logs, minute
                WHERE created_at >= minute.start AND created_at < minute.start + INTERVAL '1 minute'
                  AND status = 'attempt'
                  AND provider_identifier IS NOT NULL
                GROUP BY 1, 2, 3
                ON CONFLICT (time_bucket, provider_identifier, workspace_id) DO NOTHING
                RETURNING provider_identifier, workspace_id, total_attempts AS total, success_count * 100.0 / total_attempts AS rate
            )
            UPDATE email_providers_config AS config
            SET health_score = ROUND(config.health_score + (metrics.rate - config.health_score)
                    * CASE WHEN metrics.rate < config.health_score THEN ${FALL} ELSE ${RISE} END
                    * metrics.total / (metrics.total + ${FEW_ATTEMPTS})), updated_at = NOW()
            FROM metrics
            WHERE config.workspace_id = metrics.workspace_id AND config.identifier = metrics.provider_identifier
        `);
    }

    /** An adapter with a bad health gets no messages, so it could never show that it works again. Time also heals it. */
    async recoverIdle(): Promise<void> {
        await this.#pool.query(`
            UPDATE email_providers_config AS config SET health_score = LEAST(100, health_score + 5), updated_at = NOW()
            WHERE is_active AND health_score < 100 AND NOT EXISTS (
                SELECT 1 FROM provider_health_metrics AS metrics
                WHERE metrics.workspace_id = config.workspace_id AND metrics.provider_identifier = config.identifier
                  AND metrics.time_bucket > NOW() - INTERVAL '10 minutes'
            )
        `);
    }

    /**
     * Somebody fixed the problem and does not want to wait. The workers also end its pause, as after any change of its settings.
     * @returns False if the workspace has no such connection.
     */
    async reset(workspaceId: string, identifier: string): Promise<boolean> {
        const { rowCount } = await this.#pool.query(`
            WITH changed AS (
                UPDATE email_providers_config SET health_score = 100, updated_at = NOW()
                WHERE workspace_id = $1 AND identifier = $2
                RETURNING workspace_id
            )
            SELECT pg_notify('config_update_signal', json_build_object('workspace_id', workspace_id, 'action', 'RESET', 'settings_changed', true)::text)
            FROM changed
        `, [workspaceId, identifier]);
        return rowCount === 1;
    }

    async deleteOld(): Promise<void> {
        await this.#pool.query("DELETE FROM provider_health_metrics WHERE time_bucket < NOW() - INTERVAL '24 hours'");
    }
}
