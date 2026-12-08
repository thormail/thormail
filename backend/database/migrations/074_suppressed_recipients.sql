-- The list only answers if a recipient is in it, so each one is the first 16 bytes of its SHA-256 hash and nothing else.
-- Before, the date was part of the key, so a recipient could be there many times.
CREATE TABLE suppressed_recipients (recipient_hash UUID NOT NULL);
INSERT INTO suppressed_recipients (recipient_hash)
SELECT DISTINCT encode(substring(email_hash FROM 1 FOR 16), 'hex')::uuid FROM global_suppression_list;
ALTER TABLE suppressed_recipients ADD PRIMARY KEY (recipient_hash);
DROP TABLE global_suppression_list;
