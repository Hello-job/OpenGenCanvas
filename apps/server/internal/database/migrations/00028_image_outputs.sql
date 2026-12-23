-- +goose Up
ALTER TABLE image_assets DROP CONSTRAINT image_assets_task_id_key;
CREATE INDEX image_assets_task ON image_assets(task_id);
ALTER TABLE image_tasks ADD COLUMN image_operation jsonb NOT NULL DEFAULT 'null';
ALTER TABLE resource_reservations ADD COLUMN asset_count integer NOT NULL DEFAULT 1 CHECK(asset_count BETWEEN 0 AND 17);
CREATE TABLE image_task_outputs (
 task_id uuid NOT NULL REFERENCES image_tasks(id) ON DELETE CASCADE,
 output_index integer NOT NULL CHECK(output_index BETWEEN 0 AND 16),
 asset_id uuid NOT NULL UNIQUE REFERENCES image_assets(id),
 role text NOT NULL CHECK(role IN ('image','base','foreground')),
 name text NOT NULL DEFAULT '',
 z_index integer NOT NULL DEFAULT 0,
 bounds jsonb,
 PRIMARY KEY(task_id,output_index)
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM image_task_outputs) OR EXISTS (SELECT 1 FROM image_tasks WHERE image_operation <> 'null'::jsonb) OR EXISTS (SELECT 1 FROM image_assets WHERE task_id IS NOT NULL GROUP BY task_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'image operation/output data requires explicit handling before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE image_task_outputs;
ALTER TABLE resource_reservations DROP COLUMN asset_count;
ALTER TABLE image_tasks DROP COLUMN image_operation;
DROP INDEX image_assets_task;
ALTER TABLE image_assets ADD CONSTRAINT image_assets_task_id_key UNIQUE(task_id);
