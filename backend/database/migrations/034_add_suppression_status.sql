-- Add 'suppressed' status to email_queue
-- This status is used when an email is skipped because the recipient is on the suppression list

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
    'suppressed'    -- New: Email skipped because recipient is on suppression list, or added to suppression list
));
