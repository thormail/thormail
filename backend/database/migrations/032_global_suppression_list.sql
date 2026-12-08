-- Create the parent table for global suppression list (partitioned by hash of email_hash)
CREATE TABLE IF NOT EXISTS global_suppression_list (
    email_hash BYTEA NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (email_hash, created_at) -- Partition key must be part of PK
) PARTITION BY HASH (email_hash);

-- Create 10 partitions
CREATE TABLE global_suppression_list_0 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 0);
CREATE TABLE global_suppression_list_1 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 1);
CREATE TABLE global_suppression_list_2 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 2);
CREATE TABLE global_suppression_list_3 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 3);
CREATE TABLE global_suppression_list_4 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 4);
CREATE TABLE global_suppression_list_5 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 5);
CREATE TABLE global_suppression_list_6 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 6);
CREATE TABLE global_suppression_list_7 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 7);
CREATE TABLE global_suppression_list_8 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 8);
CREATE TABLE global_suppression_list_9 PARTITION OF global_suppression_list FOR VALUES WITH (MODULUS 10, REMAINDER 9);

-- Index for faster lookups (already covered by PK usually, but partitioning needs care)
-- Since we look up exact hash, the PK index on each partition is sufficient.
