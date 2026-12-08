-- Finds a message by any word of its address or of its subject, also by its beginning, among millions and without reading them.
-- The words are in their own table, written once when a message arrives. The workers change the queue several times for each
-- message and never touch this table, so the search costs nothing to the sending.
CREATE FUNCTION message_words_of(payload jsonb) RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT to_tsvector('simple'::regconfig, translate(COALESCE(payload->>'to', '') || ' ' || COALESCE(payload->>'subject', ''), '@.-_+', '     '))
$$;

-- With one partition for each day, as the queue, so the retention deletes the words with their messages.
CREATE TABLE message_words (
    queue_id bigint NOT NULL,
    -- Without a foreign key, as the queue: a check for each message would slow down the arrival. The words of a deleted
    -- workspace find nothing, because the search reads the queue, and they leave with their partition.
    workspace_id uuid NOT NULL,
    scheduled_at timestamptz NOT NULL,
    words tsvector NOT NULL
) PARTITION BY RANGE (scheduled_at);
CREATE TABLE message_words_default PARTITION OF message_words DEFAULT;
-- New words wait in a list of the index and join it later in bulk, so an arrival writes little (about 5 µs a message).
CREATE INDEX idx_message_words ON message_words USING gin (words) WITH (gin_pending_list_limit = 32768);

-- One statement for all the messages of a request, which arrive together.
CREATE FUNCTION save_message_words() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO message_words (queue_id, workspace_id, scheduled_at, words)
    SELECT id, workspace_id, scheduled_at, message_words_of(payload) FROM arrived;
    RETURN NULL;
END;
$$;
CREATE TRIGGER trg_save_message_words AFTER INSERT ON email_queue REFERENCING NEW TABLE AS arrived FOR EACH STATEMENT EXECUTE FUNCTION save_message_words();

INSERT INTO message_words (queue_id, workspace_id, scheduled_at, words)
SELECT id, workspace_id, scheduled_at, message_words_of(payload) FROM email_queue;
