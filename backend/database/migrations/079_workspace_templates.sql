-- A template is global, as all of them were until now, or belongs to one workspace. Its ID stays unique in the installation.
ALTER TABLE global_templates RENAME TO templates;
ALTER SEQUENCE global_templates_id_seq RENAME TO templates_id_seq;
ALTER INDEX global_templates_pkey RENAME TO templates_pkey;
ALTER INDEX idx_global_templates_folder RENAME TO idx_templates_folder;

ALTER TABLE templates ADD COLUMN workspace_id uuid REFERENCES workspaces (id) ON DELETE CASCADE;
CREATE INDEX idx_templates_workspace ON templates (workspace_id) WHERE workspace_id IS NOT NULL;

-- The processes forget a template when it changes. The dashboards of its workspace, or of all of them for a global one, see it.
CREATE OR REPLACE FUNCTION notify_template_update() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('template_update', json_build_object('id', OLD.id, 'workspace_id', OLD.workspace_id, 'action', TG_OP)::text);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
