-- +goose Up
ALTER TABLE image_tasks ADD COLUMN user_prompt text NOT NULL DEFAULT '';
ALTER TABLE image_tasks ADD COLUMN image_style jsonb NOT NULL DEFAULT 'null';
ALTER TABLE image_tasks ADD CONSTRAINT image_style_snapshot CHECK (
  (image_style = 'null'::jsonb AND user_prompt = '') OR
  (source = 'image-generator' AND jsonb_typeof(image_style) = 'object' AND
   length(user_prompt) > 0 AND image_style ? 'id' AND image_style ? 'revision' AND
   image_style ? 'promptTemplate')
);
-- +goose StatementBegin
CREATE FUNCTION protect_image_style_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.image_style <> 'null'::jsonb OR NEW.image_style <> 'null'::jsonb) AND
     (NEW.image_style IS DISTINCT FROM OLD.image_style OR
      NEW.user_prompt IS DISTINCT FROM OLD.user_prompt OR NEW.prompt IS DISTINCT FROM OLD.prompt) THEN
    RAISE EXCEPTION 'image style snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER image_style_snapshot_immutable BEFORE UPDATE ON image_tasks
  FOR EACH ROW EXECUTE FUNCTION protect_image_style_snapshot();

-- +goose Down
-- Refuse to discard accepted style snapshots.
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM image_tasks WHERE image_style <> 'null'::jsonb) THEN
    RAISE EXCEPTION 'accepted image styles prevent rollback';
  END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER image_style_snapshot_immutable ON image_tasks;
DROP FUNCTION protect_image_style_snapshot();
ALTER TABLE image_tasks DROP CONSTRAINT image_style_snapshot;
ALTER TABLE image_tasks DROP COLUMN image_style;
ALTER TABLE image_tasks DROP COLUMN user_prompt;
