-- +goose Up
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_kind_check;
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_kind_check CHECK(kind IN ('image','video','audio'));
ALTER TABLE image_tasks ADD COLUMN audio_mode text NOT NULL DEFAULT '';
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_audio_mode_check CHECK((kind='audio' AND audio_mode IN ('tts','music','soundEffect')) OR (kind<>'audio' AND audio_mode=''));
ALTER TABLE audio_assets ADD COLUMN task_id uuid REFERENCES image_tasks(id);
CREATE INDEX audio_assets_task_id_idx ON audio_assets(task_id);
CREATE TABLE audio_task_outputs (
 task_id uuid NOT NULL REFERENCES image_tasks(id) ON DELETE CASCADE,
 output_index integer NOT NULL CHECK(output_index>=0 AND output_index<17),
 asset_id uuid NOT NULL UNIQUE REFERENCES audio_assets(id),
 name text NOT NULL DEFAULT '',
 PRIMARY KEY(task_id,output_index)
);
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM image_tasks WHERE kind='audio') OR EXISTS (SELECT 1 FROM canvas_nodes WHERE data ? 'audio') THEN
  RAISE EXCEPTION 'audio tasks and mode drafts prevent rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE audio_task_outputs;
ALTER TABLE audio_assets DROP COLUMN task_id;
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_audio_mode_check;
ALTER TABLE image_tasks DROP COLUMN audio_mode;
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_kind_check;
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_kind_check CHECK(kind IN ('image','video'));
