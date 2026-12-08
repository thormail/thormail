-- Migration: Remove notify_new_email function and trigger
-- Reason: Worker uses polling fallback (5-second interval) which is sufficient.
-- This simplifies the database and removes unnecessary overhead.

-- Drop trigger first (depends on function)
DROP TRIGGER IF EXISTS trg_notify_new_email ON email_queue;

-- Drop the function
DROP FUNCTION IF EXISTS notify_new_email() CASCADE;

-- Note: The 'new_email_signal' channel will no longer receive notifications.
-- Workers rely on startJobPolling() which polls every 5 seconds.
