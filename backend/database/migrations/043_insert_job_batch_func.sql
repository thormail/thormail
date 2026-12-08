-- Migration: Create insert_job_batch function
-- Description: Efficiently inserts a batch of jobs into email_queue and worker_logs using JSONB input.
-- Optimizations: Uses ON CONFLICT DO NOTHING to ignore duplicates (idempotency).

CREATE OR REPLACE FUNCTION insert_job_batch(
    p_jobs JSONB
) RETURNS void AS $$
BEGIN
    -- CTE to parse inputs and Insert into email_queue
    WITH input_rows AS (
        SELECT
            (j->>'workspace_id')::UUID as workspace_id,
            (j->>'payload')::JSONB as payload,
            (j->>'adapterId')::TEXT as provider_identifier,
            (j->>'scheduleTimestamp')::TIMESTAMPTZ as scheduled_at,
            (j->>'id')::UUID as request_id
        FROM jsonb_array_elements(p_jobs) as j
    ),
    inserted_queue AS (
        INSERT INTO email_queue (workspace_id, payload, status, provider_identifier, scheduled_at, request_id)
        SELECT
            workspace_id,
            payload,
            'pending', -- Always pending initially
            provider_identifier,
            scheduled_at,
            request_id
        FROM input_rows
        ON CONFLICT (request_id, scheduled_at) DO NOTHING  -- Idempotency: Ignore duplicates (Must match unique index)
        RETURNING id, workspace_id, payload, scheduled_at
    )
    -- Insert corresponding logs only for actually inserted items
    INSERT INTO worker_logs (queue_id, workspace_id, status, "to", subject, created_at)
    SELECT
        id,
        workspace_id,
        CASE 
            WHEN scheduled_at > (NOW() + interval '1 minute') THEN 'scheduled' 
            ELSE 'queued' 
        END,
        payload->>'to',
        payload->>'subject',
        NOW()
    FROM inserted_queue;
END;
$$ LANGUAGE plpgsql;
