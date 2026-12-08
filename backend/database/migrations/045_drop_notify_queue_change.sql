-- Migration: Remove notify_queue_change function and trigger
-- Reason: Frontend Dashboard uses polling via API instead of real-time socket updates
-- This simplifies the database and removes unnecessary overhead.

-- Drop trigger first (depends on function)
DROP TRIGGER IF EXISTS trg_notify_queue_change ON email_queue;

-- Drop the function
DROP FUNCTION IF EXISTS notify_queue_change() CASCADE;

-- Note: The 'job_update_signal' channel will no longer receive notifications.
-- Frontend components that relied on this should use API polling instead.
