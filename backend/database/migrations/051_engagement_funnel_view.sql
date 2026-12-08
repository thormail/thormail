-- Migration: 051_engagement_funnel_view.sql
-- Description: View for delivery funnel metrics (total -> failed -> delivered)

-- Drop existing view first (required when changing columns)
DROP VIEW IF EXISTS public.vw_thormail_engagement_funnel;

CREATE VIEW public.vw_thormail_engagement_funnel AS
SELECT 
    workspace_id,
    
    -- Total emails processed (excluding pending/processing)
    COALESCE(SUM(count_val) FILTER (WHERE status NOT IN ('pending', 'processing')), 0) as total,
    
    -- Failed (all failure states)
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('failed', 'temporary_error', 'bounced', 'rejected', 'complained')), 0) as failed,
    
    -- Delivered (successful delivery)
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('delivered', 'opened', 'clicked', 'completed')), 0) as delivered,
    
    -- Discarded (manually cancelled)
    COALESCE(SUM(count_val) FILTER (WHERE status = 'discarded'), 0) as discarded

FROM public.thormail_analytics_realtime
WHERE stat_date >= CURRENT_DATE - INTERVAL '30 days'
GROUP BY workspace_id;

-- Comment for documentation
COMMENT ON VIEW public.vw_thormail_engagement_funnel IS 'Delivery funnel metrics: total processed, failed, delivered';
