-- Migration: Add 'discarded' status to email_queue
-- Description: Adds 'discarded' as a valid status for emails that are manually cleared from the queue.

ALTER TABLE email_queue DROP CONSTRAINT IF EXISTS email_queue_status_check;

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
    'clicked',      -- Webhook confirmed: Link in email was clicked
    'suppressed',   -- Email skipped because recipient is on suppression list
    'discarded'     -- Manually cleared/cancelled by user
));
