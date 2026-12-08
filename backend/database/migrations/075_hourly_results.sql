-- What each workspace sent in each hour. The workers add their results once a second, so a chart does not read the whole history.
CREATE TABLE hourly_results (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    hour TIMESTAMPTZ NOT NULL,
    -- Each connection uses its own rows, so the workers do not wait for each other.
    shard SMALLINT NOT NULL,
    sent BIGINT NOT NULL,
    failed BIGINT NOT NULL,
    PRIMARY KEY (workspace_id, hour, shard)
);

-- Finds the reasons of the last failures among millions of events. Only the failures are in it.
CREATE INDEX idx_worker_logs_failures ON worker_logs (workspace_id, created_at DESC) WHERE status = 'failed_final';
