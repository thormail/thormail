-- Vista para comparación de recibidos vs procesados por rangos de tiempo
-- Recibidos = Total de emails que entraron al sistema
-- Procesados = Emails que salieron del estado pending/processing (cualquier estado final)

CREATE OR REPLACE VIEW public.vw_thormail_growth_comparison AS
SELECT 
    workspace_id,
    
    -- Today
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE), 0) as received_today,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE AND status NOT IN ('pending', 'processing')), 0) as processed_today,
    
    -- Week (7 days)
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - INTERVAL '7 days'), 0) as received_week,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - INTERVAL '7 days' AND status NOT IN ('pending', 'processing')), 0) as processed_week,
    
    -- 15 Days
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - INTERVAL '15 days'), 0) as received_15d,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - INTERVAL '15 days' AND status NOT IN ('pending', 'processing')), 0) as processed_15d,
    
    -- Month (30 days)
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - INTERVAL '30 days'), 0) as received_month,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - INTERVAL '30 days' AND status NOT IN ('pending', 'processing')), 0) as processed_month

FROM public.thormail_analytics_realtime
WHERE stat_date >= CURRENT_DATE - INTERVAL '30 days'
GROUP BY workspace_id;
