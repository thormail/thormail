-- Migration: Replace trigger-based increment_provider_stats with aggregation function
-- The new function aggregates stats for a given time window instead of per-row trigger

-- Drop old trigger function
DROP FUNCTION IF EXISTS increment_provider_stats() CASCADE;

-- Create new aggregation function that can be called by scheduled task
CREATE OR REPLACE FUNCTION aggregate_provider_stats(p_interval INTERVAL DEFAULT INTERVAL '65 minutes')
RETURNS TABLE (
    providers_updated INTEGER
) AS $$
DECLARE
    v_count INTEGER;
BEGIN
    -- Aggregate completed/failed emails from the specified interval
    -- Uses a 5-minute buffer to avoid counting emails still being processed
    WITH aggregated AS (
        INSERT INTO provider_stats (
            workspace_id, 
            provider_identifier, 
            period_start, 
            total_sent,
            total_success,
            total_failed,
            total_temporary_error,
            last_updated
        )
        SELECT 
            eq.workspace_id,
            eq.provider_identifier,
            CURRENT_DATE as period_start,
            COUNT(*) as total_sent,
            COUNT(*) FILTER (WHERE eq.status = 'completed') as total_success,
            COUNT(*) FILTER (WHERE eq.status = 'failed') as total_failed,
            0 as total_temporary_error,
            NOW() as last_updated
        FROM email_queue eq
        WHERE eq.updated_at >= NOW() - p_interval
          AND eq.updated_at < NOW() - INTERVAL '5 minutes'
          AND eq.status IN ('completed', 'failed')
          AND eq.provider_identifier IS NOT NULL
        GROUP BY eq.workspace_id, eq.provider_identifier
        ON CONFLICT (workspace_id, provider_identifier, period_start)
        DO UPDATE SET
            total_sent = provider_stats.total_sent + EXCLUDED.total_sent,
            total_success = provider_stats.total_success + EXCLUDED.total_success,
            total_failed = provider_stats.total_failed + EXCLUDED.total_failed,
            last_updated = NOW()
        RETURNING 1
    )
    SELECT COUNT(*)::INTEGER INTO v_count FROM aggregated;
    
    providers_updated := v_count;
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION aggregate_provider_stats(INTERVAL) IS 'Aggregates email stats into provider_stats. Called hourly by scheduled task. Default interval is 65 minutes to ensure overlap.';
