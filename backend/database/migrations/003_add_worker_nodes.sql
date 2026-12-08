CREATE TABLE IF NOT EXISTS worker_nodes (
    id UUID PRIMARY KEY,
    hostname VARCHAR(255) NOT NULL,
    pid INT NOT NULL,
    status VARCHAR(50) DEFAULT 'starting',
    current_load INT DEFAULT 0,
    last_heartbeat TIMESTAMPTZ DEFAULT NOW(),
    started_at TIMESTAMPTZ DEFAULT NOW(),
    metadata JSONB DEFAULT '{}'
);

-- Index for fast lookup of active workers
CREATE INDEX idx_worker_nodes_active 
ON worker_nodes (last_heartbeat DESC);
