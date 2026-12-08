-- Trigger for Job Status Updates (Worker -> Backend)
CREATE OR REPLACE FUNCTION notify_job_update() RETURNS TRIGGER AS $$
BEGIN
    -- Notify payload: {"job_id": 1, "status": "completed", "workspace_id": "uuid"}
    PERFORM pg_notify('job_update_signal', json_build_object(
        'job_id', NEW.id,
        'status', NEW.status,
        'workspace_id', NEW.workspace_id
    )::text);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_job_update
AFTER UPDATE ON email_queue
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION notify_job_update();
