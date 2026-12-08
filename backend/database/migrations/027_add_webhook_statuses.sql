-- Add new webhook-specific statuses to email_queue
-- This allows more granular tracking of email delivery states
--
-- NOTE: Foreign key constraint from worker_logs will be added in migration 028

-- Drop the old constraint
ALTER TABLE email_queue DROP CONSTRAINT IF EXISTS email_queue_status_check;

-- Add new constraint with expanded statuses
ALTER TABLE email_queue ADD CONSTRAINT email_queue_status_check 
CHECK (status IN (
    'pending',      -- Initial state, waiting to be processed
    'processing',   -- Currently being sent by worker
    'completed',    -- Legacy: Successfully sent (use 'delivered' instead)
    'failed',       -- Legacy: Failed to send (use specific states below)
    'delivered',    -- Webhook confirmed: Email was delivered to recipient
    'bounced',      -- Webhook confirmed: Email bounced (soft bounce)
    'rejected',     -- Webhook confirmed: Email was rejected (hard bounce)
    'complained',   -- Webhook confirmed: Recipient marked as spam
    'opened',       -- Webhook confirmed: Email was opened
    'clicked'       -- Webhook confirmed: Link in email was clicked
));

-- NOTE: Optimized indices for cleanup are in migration 029
