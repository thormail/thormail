-- Migration: Add duration to worker_logs and create provider_health_metrics
-- Description: Adds duration tracking and aggregated metrics table for high-performance health monitoring.


-- 2. Create Aggregated Metrics Table
CREATE TABLE provider_health_metrics (
    id BIGSERIAL PRIMARY KEY,
    time_bucket TIMESTAMP WITH TIME ZONE NOT NULL, -- Truncated to minute
    provider_identifier VARCHAR(100) NOT NULL,
    workspace_id UUID NOT NULL,
    
    total_attempts INTEGER DEFAULT 0,
    success_count INTEGER DEFAULT 0,
    failure_count INTEGER DEFAULT 0,
    avg_duration_ms INTEGER DEFAULT 0,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for efficient time-range querying (Dashboard/Health Check)
CREATE INDEX idx_provider_health_metrics_bucket ON provider_health_metrics (time_bucket);
CREATE INDEX idx_provider_health_metrics_provider ON provider_health_metrics (provider_identifier);
CREATE INDEX idx_provider_health_metrics_workspace ON provider_health_metrics (workspace_id);

-- Unique constraint to allow upserts if we run aggregation multiple times (safety)
CREATE UNIQUE INDEX idx_provider_health_metrics_unique 
ON provider_health_metrics (time_bucket, provider_identifier, workspace_id);

COMMENT ON TABLE provider_health_metrics IS 'Aggregated 1-minute statistics for provider health monitoring.';
