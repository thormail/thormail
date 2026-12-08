-- Migration: rules multiple adapters
-- Description: Replace adapter_identifier with adapters JSONB array for weighted selection

-- 1. Add new column
ALTER TABLE adapter_routing_rules
ADD COLUMN adapters JSONB DEFAULT '[]'::jsonb;

-- 2. Migrate existing data
-- Convert single adapter_identifier to array format with default priority 100
UPDATE adapter_routing_rules
SET adapters = jsonb_build_array(
    jsonb_build_object(
        'adapter', adapter_identifier,
        'priority', 100
    )
)
WHERE adapter_identifier IS NOT NULL;

-- 3. Make column required
ALTER TABLE adapter_routing_rules
ALTER COLUMN adapters SET NOT NULL;

-- 4. Drop old column
ALTER TABLE adapter_routing_rules
DROP COLUMN adapter_identifier;

-- 5. Add GIN index for performance
CREATE INDEX idx_routing_rules_adapters ON adapter_routing_rules USING GIN (adapters);

COMMENT ON COLUMN adapter_routing_rules.adapters IS 'Array of target adapters with priorities: [{"adapter": "id", "priority": 100}]';
