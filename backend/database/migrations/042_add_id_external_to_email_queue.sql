ALTER TABLE email_queue ADD COLUMN request_id UUID;
-- Unique constraint on partitioned table MUST include the partition key (scheduled_at)
CREATE UNIQUE INDEX idx_email_queue_request_id ON email_queue(request_id, scheduled_at);
