-- 1. Enable Extensions & Polyfills
CREATE SCHEMA IF NOT EXISTS partman;
CREATE EXTENSION IF NOT EXISTS "pg_partman" WITH SCHEMA partman;



CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE workspaces (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    name VARCHAR(255) NOT NULL,
    api_key VARCHAR(255) UNIQUE NOT NULL, -- Added for Auth Middleware
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE workspace_members (
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(50) CHECK (role IN ('owner', 'admin', 'member')),
    joined_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (workspace_id, user_id)
);

-- B. Sending Configuration

CREATE TABLE email_providers_config (
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    type VARCHAR(50) NOT NULL CHECK (type IN ('smtp', 'ses', 'resend', 'sendgrid')),
    priority INT DEFAULT 0, -- Higher number = Higher priority
    credentials_enc TEXT NOT NULL, -- JSON Encrypted AES-256
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (workspace_id, priority)
);

-- C. Transactional Core (Partitioned by Time)

CREATE TABLE email_queue (
    id BIGSERIAL,
    workspace_id UUID NOT NULL,
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
    payload JSONB NOT NULL,
    attempts INT DEFAULT 0,
    priority INT DEFAULT 0, -- Added to satisfy index/query spec
    scheduled_at TIMESTAMPTZ DEFAULT NOW(),
    locked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    -- Partitioning key must be part of primary key
    PRIMARY KEY (id, scheduled_at) 
) PARTITION BY RANGE (scheduled_at);

-- Initial Partition Config via pg_partman
SELECT partman.create_parent( 
    p_parent_table => 'public.email_queue', 
    p_control => 'scheduled_at', 
    p_interval => '1 day', 
    p_premake => 7
);

UPDATE partman.part_config 
SET retention = '30 days', 
    retention_keep_table = false, -- IMPORTANTE: False para que BORRE la tabla, no solo la desacople
    retention_schema = NULL       -- Asegura que no se mueva a otro esquema de backup
WHERE parent_table = 'public.email_queue';

-- Indexes

CREATE INDEX idx_queue_poll_optimized 
ON email_queue (workspace_id, priority DESC, scheduled_at ASC)
WHERE status = 'pending';

-- Triggers for Notifications

-- 1. New Email Signal
CREATE OR REPLACE FUNCTION notify_new_email() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('new_email_signal', NEW.workspace_id::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_new_email
AFTER INSERT ON email_queue
FOR EACH ROW
EXECUTE FUNCTION notify_new_email();

-- 2. Config Update Signal
CREATE OR REPLACE FUNCTION notify_config_update() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('config_update_signal', NEW.workspace_id::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_config_update
AFTER UPDATE ON email_providers_config
FOR EACH ROW
EXECUTE FUNCTION notify_config_update();

-- 3. Workspace Update Signal (For Auth Cache Invalidation)
CREATE OR REPLACE FUNCTION notify_workspace_update() RETURNS TRIGGER AS $$
BEGIN
    -- Notify payload: {"workspace_id": 1, "action": "update"}
    PERFORM pg_notify('workspace_update_signal', json_build_object(
        'workspace_id', NEW.id,
        'action', TG_OP
    )::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_workspace_update
AFTER UPDATE ON workspaces
FOR EACH ROW
EXECUTE FUNCTION notify_workspace_update();
