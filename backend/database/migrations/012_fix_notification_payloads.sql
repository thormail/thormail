-- Standardize all notification payloads to JSON
-- This prevents pg-listen from crashing when it expects JSON but receives a raw string

-- 1. Fix notify_new_email to send JSON
CREATE OR REPLACE FUNCTION notify_new_email() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('new_email_signal', json_build_object(
        'workspace_id', NEW.workspace_id,
        'id', NEW.id
    )::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. Fix notify_config_update to send JSON
CREATE OR REPLACE FUNCTION notify_config_update() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('config_update_signal', json_build_object(
        'workspace_id', NEW.workspace_id,
        'action', TG_OP
    )::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Add comment
COMMENT ON FUNCTION notify_new_email() IS 'Sends a JSON notification when a new email is queued';
COMMENT ON FUNCTION notify_config_update() IS 'Sends a JSON notification when an email provider configuration is updated';
