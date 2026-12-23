-- +goose Up
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_source_check;
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_source_check CHECK (source IN ('', 'image-generator', 'video-generator'));
ALTER TABLE image_tasks DROP CONSTRAINT image_tool_identity;
ALTER TABLE image_tasks ADD CONSTRAINT image_tool_identity CHECK (
  (source = 'image-generator' AND kind = 'image' AND canvas_id IS NULL AND node_id IS NULL)
  OR (source = 'video-generator' AND kind = 'video' AND canvas_id IS NULL AND node_id IS NULL)
  OR (source = '' AND node_id IS NOT NULL)
);
CREATE INDEX image_tasks_video_tool_history ON image_tasks(scope_id, created_at DESC, id DESC) WHERE source = 'video-generator';

-- +goose Down
-- Existing standalone video tasks make this constraint fail rather than deleting history.
ALTER TABLE image_tasks DROP CONSTRAINT image_tool_identity;
ALTER TABLE image_tasks ADD CONSTRAINT image_tool_identity CHECK (
  (source = 'image-generator' AND kind = 'image' AND canvas_id IS NULL AND node_id IS NULL)
  OR (source = '' AND node_id IS NOT NULL)
);
ALTER TABLE image_tasks DROP CONSTRAINT image_tasks_source_check;
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_source_check CHECK (source IN ('', 'image-generator'));
DROP INDEX image_tasks_video_tool_history;
