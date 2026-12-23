-- +goose Up
ALTER TABLE image_tasks ADD COLUMN input_audio_asset_ids jsonb NOT NULL DEFAULT '[]';
ALTER TABLE image_tasks ADD CONSTRAINT image_tasks_audio_reference
 CHECK (CASE WHEN jsonb_typeof(input_audio_asset_ids) = 'array' THEN
  jsonb_array_length(input_audio_asset_ids) = 0 OR
  (kind = 'video' AND source = 'video-generator' AND jsonb_array_length(input_audio_asset_ids) = 1)
 ELSE false END);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM image_tasks WHERE input_audio_asset_ids <> '[]'::jsonb) THEN
  RAISE EXCEPTION 'Cannot remove the audio references of accepted video tasks';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE image_tasks DROP COLUMN input_audio_asset_ids;
