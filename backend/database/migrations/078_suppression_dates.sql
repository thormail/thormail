-- When each recipient entered the list, to see if bounces and complaints grow. The date of the ones that were there before is not known.
ALTER TABLE suppressed_recipients ADD COLUMN added_at timestamptz;
ALTER TABLE suppressed_recipients ALTER COLUMN added_at SET DEFAULT NOW();
CREATE INDEX idx_suppressed_added ON suppressed_recipients (added_at) WHERE added_at IS NOT NULL;
