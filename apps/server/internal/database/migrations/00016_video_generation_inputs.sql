-- +goose Up
ALTER TABLE image_tasks ADD COLUMN input_video_asset_ids jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK (jsonb_typeof(input_video_asset_ids) = 'array');

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM image_tasks WHERE input_video_asset_ids <> '[]'::jsonb) THEN
  RAISE EXCEPTION 'video input task snapshots prevent rollback';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE image_tasks DROP COLUMN input_video_asset_ids;
