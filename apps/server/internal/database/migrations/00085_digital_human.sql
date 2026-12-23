-- +goose Up
ALTER TABLE image_tasks ADD COLUMN digital_human jsonb;
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_source_check, DROP CONSTRAINT image_tool_identity;
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_source_check CHECK (source IN ('','image-generator','video-generator','digital-human')),
  ADD CONSTRAINT image_tool_identity CHECK (
    (source = 'image-generator' AND kind = 'image' AND canvas_id IS NULL AND node_id IS NULL)
    OR (source IN ('video-generator','digital-human') AND kind = 'video' AND canvas_id IS NULL AND node_id IS NULL)
    OR (source = '' AND node_id IS NOT NULL)),
  ADD CONSTRAINT digital_human_snapshot CHECK (
    (source = 'digital-human' AND digital_human IS NOT NULL AND jsonb_typeof(digital_human)='object')
    OR (source <> 'digital-human' AND digital_human IS NULL));
CREATE INDEX digital_human_history ON image_tasks(scope_id, created_at DESC, id DESC) WHERE source = 'digital-human';
CREATE TABLE tool_audio_upload_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  scope_id text NOT NULL REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED,
  request_hash text NOT NULL,
  asset_id uuid NOT NULL REFERENCES audio_assets(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,request_id)
);
-- +goose Down
ALTER TABLE image_tasks DROP CONSTRAINT digital_human_snapshot, DROP CONSTRAINT image_tasks_source_check, DROP CONSTRAINT image_tool_identity;
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_source_check CHECK (source IN ('','image-generator','video-generator')),
  ADD CONSTRAINT image_tool_identity CHECK (
    (source = 'image-generator' AND kind = 'image' AND canvas_id IS NULL AND node_id IS NULL)
    OR (source = 'video-generator' AND kind = 'video' AND canvas_id IS NULL AND node_id IS NULL)
    OR (source = '' AND node_id IS NOT NULL));
DROP INDEX digital_human_history;
ALTER TABLE image_tasks DROP COLUMN digital_human;
DROP TABLE tool_audio_upload_requests;
