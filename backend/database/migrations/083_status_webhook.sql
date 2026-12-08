-- The changes of status that an application asked to receive with `webhookUrl`. The workers send them (docs/decisions/0007).

ALTER TABLE email_queue ADD COLUMN webhook_url text;

-- What is still to be told. A row is deleted when the application received it, or a day later.
CREATE TABLE status_events (
    -- It has the time inside, so the oldest ones are found with the primary key.
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    -- One address of one workspace. It only talks to itself: two workspaces with the same address never share requests.
    destination uuid NOT NULL,
    -- Without foreign keys, as the queue: a check for each event would slow down the sending.
    workspace_id uuid NOT NULL,
    webhook_url text NOT NULL,
    queue_id bigint NOT NULL,
    request_id uuid NOT NULL,
    event text NOT NULL,
    adapter_id text,
    attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_status_events_destination ON status_events (destination, attempts, id);

-- Only the destinations that a worker is calling, or that failed and have not recovered.
CREATE TABLE status_destinations (
    id uuid PRIMARY KEY,
    claim uuid NOT NULL,
    claimed_until timestamptz NOT NULL,
    failures integer NOT NULL DEFAULT 0,
    batch_size integer NOT NULL,
    next_attempt_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE FUNCTION save_status_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO status_events (destination, workspace_id, webhook_url, queue_id, request_id, event, adapter_id)
    VALUES (
        encode(substring(sha256(convert_to(NEW.workspace_id::text || NEW.webhook_url, 'UTF8')) FOR 16), 'hex')::uuid,
        NEW.workspace_id, NEW.webhook_url, NEW.id, NEW.request_id,
        CASE NEW.status WHEN 'completed' THEN 'sent' ELSE NEW.status END, NEW.provider_identifier
    );
    RETURN NULL;
END;
$$;

-- In the transaction that changes the status, whoever changes it: a worker, a provider, a user or the maintenance.
-- The condition is checked without calling the function, so a message without an address costs almost nothing.
CREATE TRIGGER trg_save_status_event AFTER UPDATE ON email_queue FOR EACH ROW
WHEN (NEW.webhook_url IS NOT NULL AND NEW.request_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN
    ('completed', 'failed', 'delivered', 'bounced', 'rejected', 'complained', 'opened', 'clicked', 'suppressed', 'discarded'))
EXECUTE FUNCTION save_status_event();
