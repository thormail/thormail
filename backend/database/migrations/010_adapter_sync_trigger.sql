-- Trigger for adapter synchronization via PostgreSQL NOTIFY
-- Emits events when installed_modules table changes so workers can sync

-- Function that sends notification when modules change
CREATE OR REPLACE FUNCTION notify_adapter_sync()
RETURNS TRIGGER AS $$
DECLARE
    payload JSON;
    action_type TEXT;
BEGIN
    -- Determine action type
    IF (TG_OP = 'DELETE') THEN
        action_type := 'deleted';
        payload := json_build_object(
            'action', action_type,
            'package_name', OLD.package_name,
            'version', OLD.version,
            'adapter_key', OLD.adapter_key,
            'status', OLD.status
        );
    ELSIF (TG_OP = 'UPDATE') THEN
        -- Only notify if status changed or version changed
        IF (OLD.status != NEW.status OR OLD.version != NEW.version) THEN
            action_type := 'updated';
            payload := json_build_object(
                'action', action_type,
                'package_name', NEW.package_name,
                'version', NEW.version,
                'adapter_key', NEW.adapter_key,
                'status', NEW.status,
                'old_status', OLD.status,
                'old_version', OLD.version
            );
        ELSE
            -- No relevant change, skip notification
            RETURN NEW;
        END IF;
    ELSIF (TG_OP = 'INSERT') THEN
        action_type := 'inserted';
        payload := json_build_object(
            'action', action_type,
            'package_name', NEW.package_name,
            'version', NEW.version,
            'adapter_key', NEW.adapter_key,
            'status', NEW.status
        );
    END IF;

    -- Send notification
    PERFORM pg_notify('adapter_sync', payload::text);

    -- Return appropriate row
    IF (TG_OP = 'DELETE') THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for INSERT, UPDATE, DELETE
DROP TRIGGER IF EXISTS trigger_adapter_sync ON installed_modules;

CREATE TRIGGER trigger_adapter_sync
    AFTER INSERT OR UPDATE OR DELETE ON installed_modules
    FOR EACH ROW
    EXECUTE FUNCTION notify_adapter_sync();

-- Add comment
COMMENT ON FUNCTION notify_adapter_sync() IS 'Notifies workers via pg_notify when installed_modules changes';
COMMENT ON TRIGGER trigger_adapter_sync ON installed_modules IS 'Trigger for real-time adapter synchronization across workers';
