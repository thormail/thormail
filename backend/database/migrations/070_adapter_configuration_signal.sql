-- Processes keep the adapter configurations in memory. They must know when one is created, changed or deleted,
-- but not each time a worker counts a sent message.
-- "settings_changed" is false when only the health changed, so a worker does not end the pause of an adapter.

CREATE OR REPLACE FUNCTION notify_config_update() RETURNS TRIGGER AS $$
DECLARE
    changed BOOLEAN := TRUE;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        changed := (OLD.identifier, OLD.credentials_enc, OLD.is_active, OLD.priority, OLD.monthly_quota)
            IS DISTINCT FROM (NEW.identifier, NEW.credentials_enc, NEW.is_active, NEW.priority, NEW.monthly_quota)
            -- The monthly count went back to 0.
            OR (NEW.quota_usage = 0 AND OLD.quota_usage > 0);
        IF NOT changed AND OLD.health_score IS NOT DISTINCT FROM NEW.health_score THEN
            RETURN NULL;
        END IF;
    END IF;

    PERFORM pg_notify('config_update_signal', json_build_object(
        'workspace_id', COALESCE(NEW.workspace_id, OLD.workspace_id),
        'action', TG_OP,
        'settings_changed', changed
    )::text);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notify_config_update ON email_providers_config;

CREATE TRIGGER trg_notify_config_update
AFTER INSERT OR UPDATE OR DELETE ON email_providers_config
FOR EACH ROW
EXECUTE FUNCTION notify_config_update();
