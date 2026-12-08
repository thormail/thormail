-- 1. TABLA DE ANALÍTICA (Misma estructura, semántica diferente)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.thormail_analytics_realtime (
    stat_date       DATE NOT NULL,        -- Ahora representa la fecha PROGRAMADA
    workspace_id    UUID NOT NULL,
    provider        VARCHAR(50) NOT NULL,
    status          VARCHAR(50) NOT NULL,
    shard_id        INT NOT NULL,
    count_val       BIGINT DEFAULT 0,
    
    CONSTRAINT pk_thormail_analytics PRIMARY KEY (stat_date, workspace_id, provider, status, shard_id)
);

CREATE INDEX IF NOT EXISTS idx_analytics_dashboard 
ON public.thormail_analytics_realtime (workspace_id, stat_date);


-- 2. FUNCIÓN DE TRIGGER (Con lógica de Movimiento de Fechas)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION update_thormail_stats_sharded()
RETURNS TRIGGER AS $$
DECLARE
    SHARD_COUNT CONSTANT INT := 100;
    target_shard INT;
    
    -- Variables para OLD (Valores viejos)
    v_date_old DATE;
    v_provider_old VARCHAR;
    
    -- Variables para NEW (Valores nuevos)
    v_date_new DATE;
    v_provider_new VARCHAR;
BEGIN
    target_shard := FLOOR(RANDOM() * SHARD_COUNT) + 1;

    -- =========================================================================
    -- CASO: INSERT (Nuevo correo programado)
    -- =========================================================================
    IF (TG_OP = 'INSERT') THEN
        -- USAMOS scheduled_at EN LUGAR DE created_at
        v_date_new := DATE(NEW.scheduled_at);
        v_provider_new := COALESCE(NEW.provider_identifier, 'unassigned');

        INSERT INTO public.thormail_analytics_realtime 
            (stat_date, workspace_id, provider, status, shard_id, count_val)
        VALUES 
            (v_date_new, NEW.workspace_id, v_provider_new, NEW.status, target_shard, 1)
        ON CONFLICT ON CONSTRAINT pk_thormail_analytics
        DO UPDATE SET count_val = public.thormail_analytics_realtime.count_val + 1;
        
        RETURN NEW;

    -- =========================================================================
    -- CASO: UPDATE (Cambio de estado, reprogramación o movimiento de partición)
    -- =========================================================================
    ELSIF (TG_OP = 'UPDATE') THEN
        -- Detectamos cambios en Status, Provider, Workspace O FECHA (Reprogramación)
        IF (OLD.status IS DISTINCT FROM NEW.status) OR 
           (OLD.provider_identifier IS DISTINCT FROM NEW.provider_identifier) OR
           (OLD.workspace_id IS DISTINCT FROM NEW.workspace_id) OR
           (DATE(OLD.scheduled_at) IS DISTINCT FROM DATE(NEW.scheduled_at)) THEN
            
            -- 1. RESTAR del registro ANTERIOR (Usando OLD.scheduled_at)
            -- Si el correo estaba para el Lunes y se mueve al Viernes, restamos del Lunes.
            v_date_old := DATE(OLD.scheduled_at);
            v_provider_old := COALESCE(OLD.provider_identifier, 'unassigned');
            
            INSERT INTO public.thormail_analytics_realtime 
                (stat_date, workspace_id, provider, status, shard_id, count_val)
            VALUES 
                (v_date_old, OLD.workspace_id, v_provider_old, OLD.status, target_shard, -1)
            ON CONFLICT ON CONSTRAINT pk_thormail_analytics
            DO UPDATE SET count_val = public.thormail_analytics_realtime.count_val - 1;

            -- 2. SUMAR al registro NUEVO (Usando NEW.scheduled_at)
            v_date_new := DATE(NEW.scheduled_at);
            v_provider_new := COALESCE(NEW.provider_identifier, 'unassigned');

            INSERT INTO public.thormail_analytics_realtime 
                (stat_date, workspace_id, provider, status, shard_id, count_val)
            VALUES 
                (v_date_new, NEW.workspace_id, v_provider_new, NEW.status, target_shard, 1)
            ON CONFLICT ON CONSTRAINT pk_thormail_analytics
            DO UPDATE SET count_val = public.thormail_analytics_realtime.count_val + 1;
            
        END IF;
        RETURN NEW;
    END IF;
    
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- 3. APLICACIÓN DEL TRIGGER
-- -----------------------------------------------------------------------------
-- Importante: Al ser una tabla particionada, asegurate de ejecutar esto.
-- Postgres propaga el trigger a las particiones existentes y futuras.

DROP TRIGGER IF EXISTS trg_maintain_stats ON public.email_queue;

CREATE TRIGGER trg_maintain_stats 
AFTER INSERT OR UPDATE ON public.email_queue
FOR EACH ROW EXECUTE FUNCTION update_thormail_stats_sharded();


CREATE OR REPLACE VIEW public.vw_thormail_daily_metrics AS
SELECT 
    stat_date,
    workspace_id,
    
    -- Métricas Agrupadas (Negocio)
    COALESCE(SUM(count_val) FILTER (WHERE status NOT IN ('discarded', 'pending', 'processing')), 0) as total_sent,
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('delivered', 'opened', 'clicked', 'completed')), 0) as total_success,
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('complained', 'bounced', 'rejected')), 0) as total_bounced,
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('pending', 'processing')), 0) as total_pending,
    COALESCE(SUM(count_val) FILTER (WHERE status = 'failed'), 0) as total_failed,
    COALESCE(SUM(count_val) FILTER (WHERE status = 'discarded'), 0) as total_discarded,
    COALESCE(SUM(count_val) FILTER (WHERE status = 'temporary_error'), 0) as total_temporary_error,

    -- Cálculo de Tasa (Manejando división por cero)
    CASE 
        WHEN SUM(count_val) > 0 THEN 
            ROUND(
                (COALESCE(SUM(count_val) FILTER (WHERE status IN ('delivered', 'opened', 'clicked', 'completed')), 0)::DECIMAL 
                / SUM(count_val)::DECIMAL) * 100, 
            2)
        ELSE 100.00
    END as success_rate,

    -- Totales Brutos
    SUM(count_val) as total_volume

FROM public.thormail_analytics_realtime
GROUP BY 
    stat_date, 
    workspace_id;



CREATE OR REPLACE VIEW public.vw_thormail_provider_daily AS
SELECT 
    stat_date,
    workspace_id,
    provider,
    
    -- Totales y Agrupaciones de Estado
    SUM(count_val) as total_volume,
    
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('delivered', 'opened', 'clicked', 'completed')), 0) as total_success,
    COALESCE(SUM(count_val) FILTER (WHERE status IN ('failed', 'temporary_error')), 0) as total_failed,
    COALESCE(SUM(count_val) FILTER (WHERE status = 'temporary_error'), 0) as total_temporary_error

FROM public.thormail_analytics_realtime
GROUP BY 
    stat_date, 
    workspace_id, 
    provider;

CREATE OR REPLACE VIEW public.vw_thormail_status_summary AS
SELECT 
    stat_date,
    workspace_id,
    shard_id, -- Mantenemos el shard para que la suma final sea eficiente
    count_val,
    
    -- Lógica de "Case" para agrupar estados (Normalización)
    CASE
        WHEN status IN ('delivered', 'opened', 'clicked', 'completed') THEN 'completed'
        WHEN status IN ('complained', 'bounced', 'rejected') THEN 'bounced'
        ELSE status -- pending, processing, failed, discarded se quedan igual
    END as normalized_status
    
FROM public.thormail_analytics_realtime;