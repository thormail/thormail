-- Trigger for Full Queue Events (Worker/API -> Backend)
-- Notifies on INSERT, UPDATE, and DELETE

CREATE OR REPLACE FUNCTION notify_queue_change() RETURNS TRIGGER AS $$
DECLARE
    payload json;
    rec record;
    op_type text;
    prev_status text;
BEGIN
    prev_status := NULL;

    IF (TG_OP = 'DELETE') THEN
        rec := OLD;
        op_type := 'deleted';
    ELSE
        rec := NEW;
        op_type := 'updated';
        IF (TG_OP = 'INSERT') THEN
            op_type := 'created';
        ELSE
            -- For UPDATE, capture previous status to help frontend stats
            prev_status := OLD.status;
        END IF;
    END IF;

    -- Payload: 
    -- {
    --   "job": { ...full row... }, 
    --   "operation": "created" | "updated" | "deleted",
    --   "previous_status": "pending" | null
    -- }
    
    payload := json_build_object(
        'job', row_to_json(rec),
        'operation', op_type,
        'previous_status', prev_status
    );

    PERFORM pg_notify('job_update_signal', payload::text);
    
    RETURN NULL; -- Return value ignored for AFTER triggers
END;
$$ LANGUAGE plpgsql;

-- Re-create trigger to ensure it uses the new function version if needed (though function replace handles code)
-- No need to drop/create trigger itself if the definition hasn't changed, but safety first.
DROP TRIGGER IF EXISTS trg_notify_queue_change ON email_queue;

CREATE TRIGGER trg_notify_queue_change
AFTER INSERT OR UPDATE OR DELETE ON email_queue
FOR EACH ROW
EXECUTE FUNCTION notify_queue_change();
