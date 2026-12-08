-- Migration: Provider Statistics System
-- Description: Adds efficient statistics tracking for email providers with atomic counters

-- 1. Create provider statistics aggregation table
CREATE TABLE IF NOT EXISTS provider_stats (
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    provider_type VARCHAR(50) NOT NULL,
    period_start DATE NOT NULL,
    total_sent BIGINT DEFAULT 0,
    total_success BIGINT DEFAULT 0,
    total_failed BIGINT DEFAULT 0,
    total_temporary_error BIGINT DEFAULT 0,
    last_updated TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (workspace_id, provider_type, period_start)
);

-- Index for efficient queries by workspace
CREATE INDEX idx_provider_stats_workspace 
ON provider_stats(workspace_id, period_start DESC);

-- Index for global provider performance queries
CREATE INDEX idx_provider_stats_provider 
ON provider_stats(provider_type, period_start DESC);

-- 2. Add provider_type tracking column to email_queue
ALTER TABLE email_queue ADD COLUMN IF NOT EXISTS provider_type VARCHAR(50);

-- Index for efficient stats aggregation queries
CREATE INDEX idx_email_queue_provider_stats 
ON email_queue(workspace_id, provider_type, created_at, status)
WHERE status IN ('completed', 'failed');

-- 3. Create function to atomically increment provider stats
CREATE OR REPLACE FUNCTION increment_provider_stats()
RETURNS TRIGGER AS $$
BEGIN
    -- Only increment stats when transitioning from 'processing' to final state
    -- This ensures we count each email exactly once
    IF NEW.status IN ('completed', 'failed') 
       AND OLD.status = 'processing' 
       AND NEW.provider_type IS NOT NULL THEN
        
        INSERT INTO provider_stats (
            workspace_id, 
            provider_type, 
            period_start, 
            total_sent,
            total_success,
            total_failed,
            total_temporary_error,
            last_updated
        )
        VALUES (
            NEW.workspace_id,
            NEW.provider_type,
            CURRENT_DATE,
            1,
            CASE WHEN NEW.status = 'completed' THEN 1 ELSE 0 END,
            CASE WHEN NEW.status = 'failed' THEN 1 ELSE 0 END,
            0, -- temporary errors could be tracked separately if needed
            NOW()
        )
        ON CONFLICT (workspace_id, provider_type, period_start)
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

-- 4. Create trigger to automatically update stats
CREATE TRIGGER trg_update_provider_stats
AFTER UPDATE ON email_queue
FOR EACH ROW
EXECUTE FUNCTION increment_provider_stats();

-- 5. Add comments for documentation
COMMENT ON TABLE provider_stats IS 'Aggregated statistics for email providers by workspace and day';
COMMENT ON COLUMN provider_stats.provider_type IS 'Type of provider (smtp, router, dummy, etc.)';
COMMENT ON COLUMN provider_stats.period_start IS 'Start of the statistics period (daily granularity)';
COMMENT ON COLUMN provider_stats.total_sent IS 'Total number of emails processed (completed + failed)';
COMMENT ON COLUMN provider_stats.total_success IS 'Total number of successfully sent emails';
COMMENT ON COLUMN provider_stats.total_failed IS 'Total number of permanently failed emails';
COMMENT ON COLUMN provider_stats.total_temporary_error IS 'Reserved for tracking temporary errors';

COMMENT ON FUNCTION increment_provider_stats() IS 'Atomically updates provider statistics when an email reaches final state';
