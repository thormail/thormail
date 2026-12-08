-- Migration: Add corruption tracking to installed_modules
-- Author: System
-- Date: 2025-12-28

-- Add status column with corrupted state
ALTER TABLE installed_modules 
DROP CONSTRAINT IF EXISTS installed_modules_status_check;

ALTER TABLE installed_modules 
ADD CONSTRAINT installed_modules_status_check 
CHECK (status IN ('active', 'uninstalled', 'corrupted', 'disabled'));

-- Add health check tracking
ALTER TABLE installed_modules
ADD COLUMN IF NOT EXISTS last_health_check TIMESTAMP;

ALTER TABLE installed_modules
ADD COLUMN IF NOT EXISTS health_status JSONB DEFAULT '{}'::jsonb;

-- Add index for status queries
CREATE INDEX IF NOT EXISTS idx_installed_modules_status 
ON installed_modules(status) 
WHERE status = 'active';

-- Add comment
COMMENT ON COLUMN installed_modules.status IS 'Module status: active, uninstalled, corrupted, disabled';
COMMENT ON COLUMN installed_modules.last_health_check IS 'Last time module health was validated';
COMMENT ON COLUMN installed_modules.health_status IS 'JSON object with health check details and errors';
