-- Migration: Add index to worker_logs for efficient failure status lookup
-- Description: Adds a composite index on (queue_id, status, created_at) to allow efficient querying of specific statuses for a job while enabling partition pruning via created_at.

CREATE INDEX  IF NOT EXISTS idx_worker_logs_queue_status_created 
ON worker_logs (queue_id, status, created_at);
