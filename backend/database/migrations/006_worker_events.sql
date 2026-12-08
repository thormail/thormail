-- Trigger for Worker Node Events
-- Notifies on INSERT, UPDATE, and DELETE

CREATE OR REPLACE FUNCTION notify_worker_change() RETURNS TRIGGER AS $$
DECLARE
    payload json;
    rec record;
    op_type text;
BEGIN
    IF (TG_OP = 'DELETE') THEN
        rec := OLD;
        op_type := 'deleted';
    ELSE
        rec := NEW;
        op_type := 'updated';
        IF (TG_OP = 'INSERT') THEN
            op_type := 'created';
        END IF;
    END IF;

    -- Payload: {"worker_id": "uuid", "hostname": "...", "status": "active", "operation": "updated"}
    
    payload := json_build_object(
        'worker_id', rec.id,
        'hostname', rec.hostname,
        'status', rec.status,
        'operation', op_type
    );

    PERFORM pg_notify('worker_update_signal', payload::text);
    
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Drop old trigger if exists
DROP TRIGGER IF EXISTS trg_notify_worker_change ON worker_nodes;

-- Create new trigger
CREATE TRIGGER trg_notify_worker_change
AFTER INSERT OR UPDATE OR DELETE ON worker_nodes
FOR EACH ROW
EXECUTE FUNCTION notify_worker_change();
