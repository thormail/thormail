-- Migration: Fix deadlock in analytics trigger by using advisory locks
-- This prevents multiple workers from deadlocking when updating the same analytics rows

CREATE OR REPLACE FUNCTION update_thormail_stats_sharded()
RETURNS TRIGGER AS $$
DECLARE
    SHARD_COUNT CONSTANT INT := 100;
    target_shard INT;
    lock_key BIGINT;
    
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
        v_date_new := DATE(NEW.scheduled_at);
        v_provider_new := COALESCE(NEW.provider_identifier, 'unassigned');

        -- Generate lock key from workspace_id hash + date
        lock_key := hashtext(NEW.workspace_id::text || v_date_new::text);
        
        -- Acquire advisory lock (auto-released at end of transaction)
        PERFORM pg_advisory_xact_lock(lock_key);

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
        IF (OLD.status IS DISTINCT FROM NEW.status) OR 
           (OLD.provider_identifier IS DISTINCT FROM NEW.provider_identifier) OR
           (OLD.workspace_id IS DISTINCT FROM NEW.workspace_id) OR
           (DATE(OLD.scheduled_at) IS DISTINCT FROM DATE(NEW.scheduled_at)) THEN
            
            v_date_old := DATE(OLD.scheduled_at);
            v_provider_old := COALESCE(OLD.provider_identifier, 'unassigned');
            v_date_new := DATE(NEW.scheduled_at);
            v_provider_new := COALESCE(NEW.provider_identifier, 'unassigned');
            
            -- Acquire locks in consistent order to prevent deadlock
            -- Always lock the smaller key first
            IF hashtext(OLD.workspace_id::text || v_date_old::text) <= hashtext(NEW.workspace_id::text || v_date_new::text) THEN
                PERFORM pg_advisory_xact_lock(hashtext(OLD.workspace_id::text || v_date_old::text));
                PERFORM pg_advisory_xact_lock(hashtext(NEW.workspace_id::text || v_date_new::text));
            ELSE
                PERFORM pg_advisory_xact_lock(hashtext(NEW.workspace_id::text || v_date_new::text));
                PERFORM pg_advisory_xact_lock(hashtext(OLD.workspace_id::text || v_date_old::text));
            END IF;
            
            -- 1. RESTAR del registro ANTERIOR
            INSERT INTO public.thormail_analytics_realtime 
                (stat_date, workspace_id, provider, status, shard_id, count_val)
            VALUES 
                (v_date_old, OLD.workspace_id, v_provider_old, OLD.status, target_shard, -1)
            ON CONFLICT ON CONSTRAINT pk_thormail_analytics
            DO UPDATE SET count_val = public.thormail_analytics_realtime.count_val - 1;

            -- 2. SUMAR al registro NUEVO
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
