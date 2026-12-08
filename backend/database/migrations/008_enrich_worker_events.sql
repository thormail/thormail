-- Trigger for Worker Node Events
-- Notifies on INSERT, UPDATE, and DELETE with FULL payload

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

    -- Payload using consistent structure:
    -- {
    --   "worker": { ...full row, including metadata/metrics... },
    --   "operation": "created" | "updated" | "deleted"
    -- }
    
    payload := json_build_object(
        'worker', row_to_json(rec),
        'operation', op_type
    );

    PERFORM pg_notify('worker_update_signal', payload::text);
    
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Re-create trigger (optional if function name same, but good practice)
DROP TRIGGER IF EXISTS trg_notify_worker_change ON worker_nodes;

CREATE TRIGGER trg_notify_worker_change
AFTER INSERT OR UPDATE OR DELETE ON worker_nodes
FOR EACH ROW
EXECUTE FUNCTION notify_worker_change();
