-- PostgreSQL keeps what was in Redis: idempotency keys, attempt counters and password reset codes.

CREATE TABLE idempotency_keys (
    key_hash BYTEA PRIMARY KEY,
    job_id UUID NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_idempotency_keys_expires_at ON idempotency_keys (expires_at);

CREATE TABLE attempt_counters (
    key TEXT PRIMARY KEY,
    count INT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE password_reset_codes (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash BYTEA NOT NULL,
    tries INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL
);

-- Sessions opened before this time are not valid.
ALTER TABLE users ADD COLUMN sessions_valid_from TIMESTAMPTZ;

DELETE FROM app_settings WHERE key IN ('redis_host', 'redis_port', 'redis_user', 'redis_password');
-- The license of the old versions, which no longer exists.
DELETE FROM app_settings WHERE key = 'sys_integrity';

-- The backend inserts the jobs itself.
DROP FUNCTION insert_job_request(UUID, JSONB, TEXT, TIMESTAMPTZ);
DROP FUNCTION insert_job_batch(JSONB);

-- The API key of a deleted workspace must stop working too.
CREATE OR REPLACE FUNCTION notify_workspace_update() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('workspace_update_signal', json_build_object(
        'workspace_id', COALESCE(NEW.id, OLD.id),
        'action', TG_OP
    )::text);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER trg_notify_workspace_update ON workspaces;
CREATE TRIGGER trg_notify_workspace_update
AFTER UPDATE OR DELETE ON workspaces
FOR EACH ROW EXECUTE FUNCTION notify_workspace_update();
