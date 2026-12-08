-- Every process keeps the templates in memory and must know when one changes, whoever changes it.

CREATE FUNCTION notify_template_update() RETURNS TRIGGER AS $$
BEGIN
    PERFORM pg_notify('global_template_update', json_build_object('id', OLD.id, 'action', TG_OP)::text);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notify_template_update
AFTER UPDATE OR DELETE ON global_templates
FOR EACH ROW EXECUTE FUNCTION notify_template_update();
