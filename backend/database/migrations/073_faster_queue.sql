-- The daily counters, the partitions and the indexes of the queue, made for many workers at the same time.

-- The adapter that the message must use. A retry needs it, because provider_identifier says which one sent it.
ALTER TABLE email_queue ADD COLUMN requested_adapter VARCHAR(50);

-- Before, each job locked the counters of its workspace until the end of the transaction, so the workers waited for each other.
-- Now each statement adds its total once, and each connection uses its own rows.
DROP TRIGGER trg_maintain_stats ON email_queue;
DROP FUNCTION update_thormail_stats_sharded();

CREATE FUNCTION count_jobs() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO thormail_analytics_realtime AS saved (stat_date, workspace_id, provider, status, shard_id, count_val)
        SELECT scheduled_at::date, workspace_id, COALESCE(provider_identifier, 'unassigned'), status, pg_backend_pid() % 16, COUNT(*)
        FROM new_jobs
        GROUP BY 1, 2, 3, 4
        ORDER BY 1, 2, 3, 4 -- Always the same order, so two statements cannot block each other.
        ON CONFLICT (stat_date, workspace_id, provider, status, shard_id) DO UPDATE SET count_val = saved.count_val + EXCLUDED.count_val;
    ELSE
        INSERT INTO thormail_analytics_realtime AS saved (stat_date, workspace_id, provider, status, shard_id, count_val)
        SELECT scheduled_at::date, workspace_id, COALESCE(provider_identifier, 'unassigned'), status, pg_backend_pid() % 16, SUM(change)
        FROM (
            SELECT scheduled_at, workspace_id, provider_identifier, status, 1 AS change FROM new_jobs
            UNION ALL
            SELECT scheduled_at, workspace_id, provider_identifier, status, -1 FROM old_jobs
        ) AS changes
        GROUP BY 1, 2, 3, 4
        HAVING SUM(change) <> 0
        ORDER BY 1, 2, 3, 4
        ON CONFLICT (stat_date, workspace_id, provider, status, shard_id) DO UPDATE SET count_val = saved.count_val + EXCLUDED.count_val;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_count_new_jobs AFTER INSERT ON email_queue
REFERENCING NEW TABLE AS new_jobs FOR EACH STATEMENT EXECUTE FUNCTION count_jobs();

CREATE TRIGGER trg_count_changed_jobs AFTER UPDATE ON email_queue
REFERENCING OLD TABLE AS old_jobs NEW TABLE AS new_jobs FOR EACH STATEMENT EXECUTE FUNCTION count_jobs();

-- The backend calculates the statistics from the counters.
DROP VIEW vw_thormail_capacity_analytics, vw_thormail_daily_metrics, vw_thormail_engagement_funnel, vw_thormail_growth_comparison,
    vw_thormail_health_metrics, vw_thormail_provider_daily, vw_thormail_status_summary;
DROP FUNCTION aggregate_provider_stats(INTERVAL);
DROP TABLE provider_stats;

-- The monthly quota is one counter now.
DROP TABLE quota_reservations;

-- Indexes that no query uses, and that each message had to update.
DROP INDEX idx_queue_response, idx_email_queue_provider_stats, idx_queue_cleanup_optimized, idx_queue_final_states, idx_queue_poll_optimized;
DROP INDEX idx_worker_logs_queue_id, idx_worker_logs_workspace_id;
ALTER TABLE email_queue DROP COLUMN priority;

CREATE INDEX idx_queue_pending ON email_queue (workspace_id, scheduled_at, id) WHERE status = 'pending';
CREATE INDEX idx_queue_processing ON email_queue (locked_at) WHERE status = 'processing';
CREATE INDEX idx_queue_workspace ON email_queue (workspace_id, scheduled_at DESC);
CREATE INDEX idx_worker_logs_workspace ON worker_logs (workspace_id, created_at DESC);
-- The rows are written in order of time, so this small index is enough to find the last minute.
CREATE INDEX idx_worker_logs_time ON worker_logs USING brin (created_at) WITH (pages_per_range = 16);

-- The backend creates and deletes the partitions itself. Nothing ran the maintenance of pg_partman.
INSERT INTO app_settings (key, value)
SELECT 'retention_days', to_jsonb(GREATEST(30, CEIL(EXTRACT(EPOCH FROM COALESCE(retention, '30 days')::interval) / 86400)::int))
FROM partman.part_config WHERE parent_table = 'public.email_queue'
ON CONFLICT (key) DO NOTHING;
SET LOCAL client_min_messages = warning;
DROP SCHEMA partman CASCADE;

-- The date when the monthly count started, so a reset is not lost if the backend is stopped or the month is short.
ALTER TABLE email_providers_config ADD COLUMN quota_started_on DATE NOT NULL DEFAULT CURRENT_DATE;
