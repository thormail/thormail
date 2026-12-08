-- Migration: Create insert_job_request function
-- Description: Stored function to insert into email_queue and worker_logs in a single transaction/roundtrip.

CREATE OR REPLACE FUNCTION insert_job_request(
    p_workspace_id UUID,
    p_payload JSONB,
    p_adapter_id TEXT,
    p_scheduled_at TIMESTAMPTZ
) RETURNS BIGINT AS $$
DECLARE
    v_queue_id BIGINT;
    v_log_status VARCHAR(50);
BEGIN
    -- Determine log status based on schedule
    -- If p_scheduled_at is significantly in the future (e.g. > 1 min from now), it's 'scheduled', else 'queued'
    -- However, strictly following the controller logic:
    -- In controller: status: scheduledAt ? 'scheduled' : 'queued'
    -- Here check if p_scheduled_at > NOW()
    IF p_scheduled_at > NOW() THEN
        v_log_status := 'scheduled';
    ELSE
        v_log_status := 'queued';
    END IF;

    -- 1. Insertar en la cola
    INSERT INTO email_queue (workspace_id, payload, status, provider_identifier, scheduled_at)
    VALUES (p_workspace_id, p_payload, 'pending', p_adapter_id, p_scheduled_at)
    RETURNING id INTO v_queue_id;

    -- 2. Insertar en el log (Esto ocurre dentro del mismo viaje de red)
    INSERT INTO worker_logs (queue_id, workspace_id, status, "to", subject, created_at)
    VALUES (v_queue_id, p_workspace_id, v_log_status, p_payload->>'to', p_payload->>'subject', NOW());

    RETURN v_queue_id;
END;
$$ LANGUAGE plpgsql;
