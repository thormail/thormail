-- Add optimized indices for email_queue cleanup operations
-- These indices significantly improve the performance of the scheduled cleanup task

-- Composite index for efficient cleanup operations
-- This index is critical for the scheduled cleanup task that runs daily
-- Query pattern: WHERE status NOT IN ('pending', 'processing') AND created_at < threshold
-- The composite index allows Postgres to:
-- 1. Filter by status first (high cardinality)
-- 2. Then scan by created_at (range scan)
-- This results in MUCH faster DELETEs on large tables
CREATE INDEX IF NOT EXISTS idx_queue_cleanup_optimized 
ON email_queue (status, created_at)
WHERE status NOT IN ('pending', 'processing');

-- Additional index for webhook status queries (if needed for reporting)
-- This is a covering index for queries that filter on final states
CREATE INDEX IF NOT EXISTS idx_queue_final_states 
ON email_queue (created_at DESC, status) 
WHERE status NOT IN ('pending', 'processing');
