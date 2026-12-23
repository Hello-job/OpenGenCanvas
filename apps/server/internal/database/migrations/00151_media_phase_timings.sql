-- +goose Up
ALTER TABLE published_models ADD COLUMN display_icon text NOT NULL DEFAULT '',
 ADD COLUMN display_description text NOT NULL DEFAULT '';
ALTER TABLE model_route_attempts
 ADD COLUMN queued_at timestamptz,
 ADD COLUMN output_ready_at timestamptz,
 ADD COLUMN archived_at timestamptz;

-- +goose StatementBegin
CREATE FUNCTION measure_media_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE model_route_attempts SET
  output_ready_at = CASE WHEN NEW.status='saving' THEN coalesce(output_ready_at,clock_timestamp()) ELSE output_ready_at END,
  archived_at = CASE WHEN NEW.status='succeeded' AND OLD.status='saving' AND output_ready_at IS NOT NULL
                     THEN coalesce(archived_at,clock_timestamp()) ELSE archived_at END
 WHERE business_id='media:' || NEW.id::text AND attempt=NEW.route_attempt;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER measure_media_attempt AFTER UPDATE OF status ON image_tasks
 FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('saving','succeeded'))
 EXECUTE FUNCTION measure_media_attempt();

-- +goose Down
ALTER TABLE published_models DROP COLUMN display_icon, DROP COLUMN display_description;
DROP TRIGGER measure_media_attempt ON image_tasks;
DROP FUNCTION measure_media_attempt();
ALTER TABLE model_route_attempts DROP COLUMN archived_at, DROP COLUMN output_ready_at, DROP COLUMN queued_at;
