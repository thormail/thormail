-- Trigger for Full Queue Events (Worker/API -> Backend)
-- Notifies on INSERT, UPDATE, and DELETE

CREATE OR REPLACE FUNCTION notify_queue_change() RETURNS TRIGGER AS $$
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

    -- Payload: {"job_id": 1, "status": "completed", "workspace_id": "uuid", "operation": "updated"}
    -- We include 'operation' so the frontend knows if it needs to add/remove or just update.
    -- Although for now we just refresh everything, this is future-proof.
    
    payload := json_build_object(
        'job_id', rec.id,
        'status', rec.status,
        'workspace_id', rec.workspace_id,
        'operation', op_type
    );

    PERFORM pg_notify('job_update_signal', payload::text);
    
    RETURN NULL; -- Return value ignored for AFTER triggers
END;
$$ LANGUAGE plpgsql;

-- Drop old trigger if exists
DROP TRIGGER IF EXISTS trg_notify_job_update ON email_queue;

-- Create new comprehensive trigger
CREATE TRIGGER trg_notify_queue_change
AFTER INSERT OR UPDATE OR DELETE ON email_queue
FOR EACH ROW
EXECUTE FUNCTION notify_queue_change();
