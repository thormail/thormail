-- Table for tracking installed adapter modules
CREATE TABLE IF NOT EXISTS installed_modules (
    id SERIAL PRIMARY KEY,
    package_name VARCHAR(255) UNIQUE NOT NULL,
    version VARCHAR(50) NOT NULL,
    adapter_key VARCHAR(100) NOT NULL,
    metadata JSONB NOT NULL,
    installed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    installed_by UUID REFERENCES users(id),
    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(50) DEFAULT 'active',
    CONSTRAINT check_package_name CHECK (package_name ~ '^thormail-adapter-')
);

-- Indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_modules_status ON installed_modules(status);
CREATE INDEX IF NOT EXISTS idx_modules_installed_at ON installed_modules(installed_at DESC);
CREATE INDEX IF NOT EXISTS idx_modules_adapter_key ON installed_modules(adapter_key);

-- Trigger to automatically update last_updated timestamp
CREATE OR REPLACE FUNCTION update_modules_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.last_updated = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_update_modules_timestamp
    BEFORE UPDATE ON installed_modules
    FOR EACH ROW
    EXECUTE FUNCTION update_modules_timestamp();

-- Add comment for documentation
COMMENT ON TABLE installed_modules IS 'Tracks externally installed adapter modules from npm';
COMMENT ON COLUMN installed_modules.package_name IS 'Full npm package name (e.g., thormail-adapter-mailchimp)';
COMMENT ON COLUMN installed_modules.adapter_key IS 'Adapter key without prefix (e.g., mailchimp)';
COMMENT ON COLUMN installed_modules.metadata IS 'Adapter metadata from getMetadata() method';
COMMENT ON COLUMN installed_modules.status IS 'Module status: active, uninstalled, disabled';
