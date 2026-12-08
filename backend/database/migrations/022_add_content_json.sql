ALTER TABLE global_templates
ADD COLUMN IF NOT EXISTS content_json JSONB DEFAULT '{}'::jsonb;
