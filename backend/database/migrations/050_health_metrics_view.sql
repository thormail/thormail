-- Vista para métricas de salud del servicio
-- Compara métricas actuales vs promedios históricos para detectar anomalías

CREATE OR REPLACE VIEW public.vw_thormail_health_metrics AS
SELECT 
    workspace_id,
    
    -- Métricas de Hoy
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE), 0) as total_today,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE AND status IN ('failed', 'temporary_error')), 0) as failures_today,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE AND status IN ('bounced', 'rejected', 'complained')), 0) as bounces_today,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE AND status IN ('pending', 'processing')), 0) as pending_today,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date = CURRENT_DATE AND status NOT IN ('pending', 'processing', 'discarded')), 0) as processed_today,
    
    -- Promedios últimos 7 días (excluyendo hoy)
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - 7 AND stat_date < CURRENT_DATE) / NULLIF(7, 0), 0) as avg_daily_total,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - 7 AND stat_date < CURRENT_DATE AND status IN ('failed', 'temporary_error')) / NULLIF(7, 0), 0) as avg_daily_failures,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - 7 AND stat_date < CURRENT_DATE AND status IN ('bounced', 'rejected', 'complained')) / NULLIF(7, 0), 0) as avg_daily_bounces,
    COALESCE(SUM(count_val) FILTER (WHERE stat_date >= CURRENT_DATE - 7 AND stat_date < CURRENT_DATE AND status NOT IN ('pending', 'processing', 'discarded')) / NULLIF(7, 0), 0) as avg_daily_processed

FROM public.thormail_analytics_realtime
WHERE stat_date >= CURRENT_DATE - 7
GROUP BY workspace_id;
