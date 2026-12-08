-- Migration: Remove trg_update_provider_stats trigger
-- Reason: Provider stats will be aggregated by a scheduled task every 60 minutes instead of per-email triggers
-- This reduces database load during high-volume email processing

-- Drop trigger
DROP TRIGGER IF EXISTS trg_update_provider_stats ON email_queue;

-- Keep the function for reference or manual calls (can be used by cron)
-- Note: The scheduled task will use a different aggregation query
