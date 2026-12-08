-- Migration: Add message_id_hash for efficient webhook lookups
-- Description: Adds an indexed column to store hashed [WORKSPACE-ID]-[ADAPTER-ID]-[RESPONSE-ID] for ultra-efficient unique lookups.

ALTER TABLE email_queue ADD COLUMN IF NOT EXISTS message_id_hash VARCHAR(64);

-- Regular index for ultra-efficient lookup. 
-- Note: UNIQUE index on partitioned tables must include the partition key (created_at).
-- Since message_id_hash is unique across adapters, a regular index is sufficient for performance.
CREATE INDEX IF NOT EXISTS idx_email_queue_message_id_hash ON email_queue (message_id_hash) WHERE message_id_hash IS NOT NULL;

COMMENT ON COLUMN email_queue.message_id_hash IS 'SHA-256 hash of [adapter_identifier]-[provider_response_id] for webhook identification.';
