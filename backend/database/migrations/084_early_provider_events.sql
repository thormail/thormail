-- A provider can tell the result of a message before the worker saves that it was sent. Its result waits here for a moment.

CREATE TABLE early_provider_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Without foreign keys, as the queue: a row lives for minutes.
    workspace_id uuid NOT NULL,
    adapter_id text NOT NULL,
    message_id_hash text NOT NULL,
    adapter_status text NOT NULL,
    -- What the provider sent, for the history. Nothing if it is too large to keep for each result.
    event jsonb,
    created_at timestamptz NOT NULL DEFAULT NOW(),
    next_attempt_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_early_provider_events_next ON early_provider_events (next_attempt_at);
CREATE INDEX idx_early_provider_events_workspace ON early_provider_events (workspace_id);
