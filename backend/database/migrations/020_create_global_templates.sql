CREATE TABLE IF NOT EXISTS global_templates (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    subject VARCHAR(255),
    content_html TEXT,
    content_text TEXT,
    folder VARCHAR(100), -- Supports one level deep folder organization
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for faster folder lookup
CREATE INDEX IF NOT EXISTS idx_global_templates_folder ON global_templates(folder);
