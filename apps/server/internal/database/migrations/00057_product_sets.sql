-- +goose Up
ALTER TABLE image_tasks ADD COLUMN product_set jsonb;
ALTER TABLE image_tasks ADD CONSTRAINT image_task_product_set_source CHECK (
  product_set IS NULL OR (source = 'image-generator' AND kind = 'image' AND
    jsonb_typeof(product_set) = 'object' AND product_set ? 'revision' AND product_set ? 'batchId')
);
ALTER TABLE image_tasks DROP CONSTRAINT image_style_snapshot;
ALTER TABLE image_tasks ADD CONSTRAINT image_style_snapshot CHECK (
  (image_style = 'null'::jsonb AND (user_prompt = '' OR product_set IS NOT NULL)) OR
  (source = 'image-generator' AND product_set IS NULL AND jsonb_typeof(image_style) = 'object' AND
   length(user_prompt) > 0 AND image_style ? 'id' AND image_style ? 'revision' AND
   image_style ? 'promptTemplate')
);
CREATE INDEX image_tasks_product_sets ON image_tasks(scope_id, created_at DESC, id DESC)
  WHERE product_set IS NOT NULL;
-- +goose StatementBegin
CREATE FUNCTION protect_product_set_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.product_set IS NOT NULL OR NEW.product_set IS NOT NULL) AND
     ROW(NEW.product_set, NEW.user_prompt, NEW.prompt, NEW.input_asset_ids, NEW.parameters,
         NEW.model_id, NEW.template_revision, NEW.scope_id, NEW.user_id)
     IS DISTINCT FROM
     ROW(OLD.product_set, OLD.user_prompt, OLD.prompt, OLD.input_asset_ids, OLD.parameters,
         OLD.model_id, OLD.template_revision, OLD.scope_id, OLD.user_id) THEN
    RAISE EXCEPTION 'product set snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER product_set_snapshot_immutable BEFORE UPDATE ON image_tasks
  FOR EACH ROW EXECUTE FUNCTION protect_product_set_snapshot();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM image_tasks WHERE product_set IS NOT NULL) THEN
    RAISE EXCEPTION 'accepted product sets prevent rollback';
  END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER product_set_snapshot_immutable ON image_tasks;
DROP FUNCTION protect_product_set_snapshot();
ALTER TABLE image_tasks DROP CONSTRAINT image_style_snapshot;
ALTER TABLE image_tasks ADD CONSTRAINT image_style_snapshot CHECK (
  (image_style = 'null'::jsonb AND user_prompt = '') OR
  (source = 'image-generator' AND jsonb_typeof(image_style) = 'object' AND
   length(user_prompt) > 0 AND image_style ? 'id' AND image_style ? 'revision' AND
   image_style ? 'promptTemplate')
);
ALTER TABLE image_tasks DROP CONSTRAINT image_task_product_set_source;
DROP INDEX image_tasks_product_sets;
ALTER TABLE image_tasks DROP COLUMN product_set;
