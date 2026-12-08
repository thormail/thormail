-- Migration: 052_capacity_analytics_view.sql
-- Description: View for capacity analytics (daily avg, hourly avg, per-minute avg, max capacity, usage %)

DROP VIEW IF EXISTS public.vw_thormail_capacity_analytics;

CREATE VIEW public.vw_thormail_capacity_analytics AS
WITH daily_volumes AS (
    SELECT 
        workspace_id,
        stat_date,
        SUM(count_val) as daily_total
    FROM public.thormail_analytics_realtime
    WHERE stat_date >= CURRENT_DATE - INTERVAL '30 days'
      AND status IN ('sent', 'delivered', 'opened', 'clicked', 'completed')
    -- Removed exclusion of current date to ensure data shows up in dev/testing
    GROUP BY workspace_id, stat_date
),
stats AS (
    SELECT
        workspace_id,
        COUNT(DISTINCT stat_date) as days_with_data,
        COALESCE(AVG(daily_total), 0) as avg_daily,
        COALESCE(MAX(daily_total), 0) as max_daily,
        COALESCE(MIN(daily_total), 0) as min_daily,
        COALESCE(SUM(daily_total), 0) as total_30d
    FROM daily_volumes
    GROUP BY workspace_id
),
today_volume AS (
    SELECT 
        workspace_id,
        COALESCE(SUM(count_val), 0) as today_total
    FROM public.thormail_analytics_realtime
    WHERE stat_date = CURRENT_DATE
      AND status IN ('sent', 'delivered', 'opened', 'clicked', 'completed')
    GROUP BY workspace_id
)
SELECT 
    s.workspace_id,
    -- Daily metrics
    ROUND(s.avg_daily) as avg_daily,
    s.max_daily as max_capacity,
    s.min_daily,
    s.total_30d,
    s.days_with_data,
    COALESCE(t.today_total, 0) as today_volume,
    
    -- Hourly metrics (based on daily avg / 24 hours)
    ROUND(s.avg_daily / 24) as avg_hourly,
    ROUND(s.max_daily / 24) as max_hourly,
    
    -- Per-minute metrics (based on daily avg / 1440 minutes)
    ROUND(s.avg_daily / 1440, 2) as avg_per_minute,
    ROUND(s.max_daily / 1440, 2) as max_per_minute,
    
    -- Usage percentage (today vs max capacity)
    -- If max_daily is 0 or equal to today, usage is 100% or based on potential
    CASE 
        WHEN s.max_daily > 0 THEN ROUND((COALESCE(t.today_total, 0)::numeric / s.max_daily) * 100, 1)
        ELSE 0
    END as usage_percent,
    
    -- Avg usage percentage (how much of our max capacity do we use on avg)
    CASE 
        WHEN s.max_daily > 0 THEN ROUND((s.avg_daily / s.max_daily) * 100, 1)
        ELSE 0
    END as avg_usage_percent
FROM stats s
LEFT JOIN today_volume t ON s.workspace_id = t.workspace_id;

COMMENT ON VIEW public.vw_thormail_capacity_analytics IS 'Capacity analytics: daily/hourly/minute avg, max capacity, usage percentage';
