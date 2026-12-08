-- Migration: Fix increment_provider_stats function to use provider_identifier
-- Description: Updates the trigger function to reference the renamed column

CREATE OR REPLACE FUNCTION increment_provider_stats()
RETURNS TRIGGER AS $$
BEGIN
    -- Only increment stats when transitioning from 'processing' to final state
    -- This ensures we count each email exactly once
    IF NEW.status IN ('completed', 'failed') 
       AND OLD.status = 'processing' 
       AND NEW.provider_identifier IS NOT NULL THEN
        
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
        VALUES (
            NEW.workspace_id,
            NEW.provider_identifier,
            CURRENT_DATE,
            1,
            CASE WHEN NEW.status = 'completed' THEN 1 ELSE 0 END,
            CASE WHEN NEW.status = 'failed' THEN 1 ELSE 0 END,
            0, -- temporary errors could be tracked separately if needed
            NOW()
        )
        ON CONFLICT (workspace_id, provider_identifier, period_start)
        DO UPDATE SET
            total_sent = provider_stats.total_sent + 1,
            total_success = provider_stats.total_success + 
                CASE WHEN NEW.status = 'completed' THEN 1 ELSE 0 END,
            total_failed = provider_stats.total_failed + 
                CASE WHEN NEW.status = 'failed' THEN 1 ELSE 0 END,
            last_updated = NOW();
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
