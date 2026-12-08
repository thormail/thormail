-- Migration: Create worker_logs table (Partitioned by Time)
-- Description: Stores high-volume worker logs, partitioned by created_at using pg_partman.

CREATE TABLE worker_logs (
    id BIGSERIAL, 
    queue_id BIGINT NOT NULL,
    workspace_id UUID NOT NULL,
    status VARCHAR(50) NOT NULL,
    provider_identifier VARCHAR(100),
    "to" TEXT, 
    subject TEXT,
    error TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    metadata JSONB,
    duration_ms INTEGER,
    PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

-- Initial Partition Config via pg_partman
SELECT partman.create_parent( 
    p_parent_table => 'public.worker_logs', 
    p_control => 'created_at', 
    p_interval => '1 day', 
    p_premake => 7
);

UPDATE partman.part_config 
SET retention = '30 days', 
    retention_keep_table = false,
    retention_schema = NULL
WHERE parent_table = 'public.worker_logs';

-- Indexes
CREATE INDEX idx_worker_logs_queue_id ON worker_logs (queue_id);
CREATE INDEX idx_worker_logs_workspace_id ON worker_logs (workspace_id);
-- idx_worker_logs_created_at is implicitly handled by partitioning but good to have explicit index if needed for range queries 
-- independent of partition pruning, though partman usually handles the index on the column effectively.
-- We will keep additional helpful indexes.

COMMENT ON TABLE worker_logs IS 'Historical log of all worker actions on email jobs, partitioned by range(created_at).';
