-- Add response column to email_queue for storing provider response data
-- This stores the response ID and other metadata from the email provider

ALTER TABLE email_queue ADD COLUMN IF NOT EXISTS response JSONB;

-- Add index for querying by response id
CREATE INDEX IF NOT EXISTS idx_queue_response ON email_queue USING GIN (response);

COMMENT ON COLUMN email_queue.response IS 'JSON object containing provider response data, e.g., {"id": "message-id-123"}';
