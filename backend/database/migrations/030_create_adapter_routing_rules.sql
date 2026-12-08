-- Migration: Create Adapter Routing Rules System
-- Description: Generic routing rules for dynamic adapter selection based on any payload field

-- 1. Create routing rules table
CREATE TABLE adapter_routing_rules (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    priority INT DEFAULT 0, -- Higher = evaluated first
    
    -- Rule Definition (Generic)
    field_path VARCHAR(255) NOT NULL, -- JSON path: 'to', 'subject', 'data.phone', etc.
    match_type VARCHAR(50) NOT NULL CHECK (match_type IN ('exact', 'regex', 'prefix', 'suffix', 'domain', 'contains')),
    match_value TEXT NOT NULL, -- The value to match against
    
    -- Action
    adapter_identifier VARCHAR(255) NOT NULL, -- Which adapter to use if match
    
    -- Metadata
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Ensure adapter exists in workspace
    CONSTRAINT fk_adapter FOREIGN KEY (workspace_id, adapter_identifier) 
        REFERENCES email_providers_config(workspace_id, identifier) ON DELETE CASCADE
);

-- 2. Indices for performance (critical for high-throughput)
-- Primary query pattern: Get active rules for workspace ordered by priority
CREATE INDEX idx_routing_rules_workspace_active 
    ON adapter_routing_rules(workspace_id, is_active, priority DESC) 
    WHERE is_active = TRUE;

-- For adapter management (show which rules use this adapter)
CREATE INDEX idx_routing_rules_adapter 
    ON adapter_routing_rules(workspace_id, adapter_identifier);

-- For name-based searches
CREATE INDEX idx_routing_rules_name 
    ON adapter_routing_rules(workspace_id, name);

-- 3. Trigger for cache invalidation notification
CREATE OR REPLACE FUNCTION notify_routing_rules_update() RETURNS TRIGGER AS $$
BEGIN
    -- Notify backend to invalidate cache for this workspace
    PERFORM pg_notify('routing_rules_update', json_build_object(
        'workspace_id', COALESCE(NEW.workspace_id, OLD.workspace_id),
        'action', TG_OP,
        'rule_id', COALESCE(NEW.id, OLD.id)
    )::text);
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_routing_rules_update
AFTER INSERT OR UPDATE OR DELETE ON adapter_routing_rules
FOR EACH ROW
EXECUTE FUNCTION notify_routing_rules_update();

-- 4. Comments for documentation
COMMENT ON TABLE adapter_routing_rules IS 'Generic routing rules for automatic adapter selection based on payload fields';
COMMENT ON COLUMN adapter_routing_rules.field_path IS 'JSON path to payload field (e.g., "to", "subject", "data.phone")';
COMMENT ON COLUMN adapter_routing_rules.match_type IS 'Type of match: exact, regex, prefix, suffix, domain, contains';
COMMENT ON COLUMN adapter_routing_rules.match_value IS 'Value to match against (pattern for regex, string for others)';
COMMENT ON COLUMN adapter_routing_rules.priority IS 'Evaluation order (higher numbers evaluated first)';
COMMENT ON COLUMN adapter_routing_rules.adapter_identifier IS 'Target adapter to use when rule matches';
