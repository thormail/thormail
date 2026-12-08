-- Fix: Reduce notify_queue_change payload to prevent "payload string too long" error
-- Postgres NOTIFY has an 8KB limit. Sending full rows (including email body) exceeds this limit.
-- Solution: Send only minimal metadata (id, workspace_id, status, operation)
-- Frontend/Backend can fetch full details via API if needed.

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
            prev_status := OLD.status;
        END IF;
    END IF;

    -- Ultra-minimal payload: only IDs
    payload := json_build_object(
        'job', json_build_object(
            'id', rec.id,
            'workspace_id', rec.workspace_id,
            'status', rec.status
        ),
        'operation', op_type,
        'previous_status', prev_status
    );

    PERFORM pg_notify('job_update_signal', payload::text);
    
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Add comment
COMMENT ON FUNCTION notify_queue_change() IS 'Sends a minimal JSON notification when email_queue changes (prevents payload too long error)';
