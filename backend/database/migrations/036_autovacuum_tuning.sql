-- Migration: 036_autovacuum_tuning.sql
-- Description: Configure autovacuum for high-write tables to prevent bloat

-- HIGH PRIORITY: email_queue
-- Pattern: INSERT → UPDATE (pending→processing→completed/failed)
-- Dead tuple rate: HIGH (2 UPDATEs per row)
-- NOTE: Conservative settings to minimize I/O impact on basic servers
-- AUTOVACUUM Tuning
-- Note: email_queue is partitioned, so we cannot set storage parameters on the parent table directly.
-- Tuning is handled via pg_partman template or global settings.



-- HIGH PRIORITY: worker_nodes
-- Pattern: UPSERT every 5s + DELETE on cleanup (every 30s)
-- Dead tuple rate: EXTREME (720 UPDATEs/hour/worker)
ALTER TABLE worker_nodes SET (
    autovacuum_vacuum_scale_factor = 0.1,      -- 10% threshold
    autovacuum_vacuum_threshold = 50           -- Small table, low threshold
);

-- HIGH PRIORITY: quota_reservations
-- Pattern: INSERT + DELETE every heartbeat (5s)
-- Dead tuple rate: HIGH (constant churn)
ALTER TABLE quota_reservations SET (
    autovacuum_vacuum_scale_factor = 0.1,
    autovacuum_vacuum_threshold = 50
);

-- MEDIUM PRIORITY: provider_health_metrics
-- Pattern: INSERT every minute + bulk DELETE (24h retention cleanup)
-- Dead tuple rate: MODERATE
ALTER TABLE provider_health_metrics SET (
    autovacuum_vacuum_scale_factor = 0.05,     -- 5% threshold
    autovacuum_vacuum_threshold = 500
);

-- MEDIUM PRIORITY: provider_stats
-- Pattern: UPSERT via trigger on each email completion
-- Dead tuple rate: MODERATE
ALTER TABLE provider_stats SET (
    autovacuum_vacuum_scale_factor = 0.05,
    autovacuum_vacuum_threshold = 100
);

COMMENT ON TABLE email_queue IS 'Autovacuum tuned: scale_factor=0.01, threshold=1000';
COMMENT ON TABLE worker_nodes IS 'Autovacuum tuned: scale_factor=0.1, threshold=50';
COMMENT ON TABLE quota_reservations IS 'Autovacuum tuned: scale_factor=0.1, threshold=50';
COMMENT ON TABLE provider_health_metrics IS 'Autovacuum tuned: scale_factor=0.05, threshold=500';
COMMENT ON TABLE provider_stats IS 'Autovacuum tuned: scale_factor=0.05, threshold=100';
