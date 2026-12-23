-- +goose Up
ALTER TABLE image_tasks
  ADD COLUMN retake jsonb,
  ADD COLUMN retake_source_id uuid GENERATED ALWAYS AS ((retake->>'sourceAssetId')::uuid) STORED
    REFERENCES video_assets(id),
  ADD CONSTRAINT video_retake_selection CHECK (
    retake IS NULL OR (
      source = 'video-generator' AND kind = 'video' AND jsonb_typeof(retake) = 'object'
      AND retake ?& ARRAY['sourceAssetId','startMs','endMs'] AND retake_source_id IS NOT NULL
      AND (retake->>'startMs')::bigint >= 0
      AND (retake->>'endMs')::bigint - (retake->>'startMs')::bigint BETWEEN 4000 AND 10000
      AND jsonb_array_length(input_video_asset_ids) = 1
    )
  );
CREATE INDEX image_tasks_retake_source ON image_tasks(retake_source_id) WHERE retake_source_id IS NOT NULL;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM image_tasks WHERE retake IS NOT NULL) THEN
    RAISE EXCEPTION 'video retake history prevents rollback';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE image_tasks DROP CONSTRAINT video_retake_selection, DROP COLUMN retake_source_id, DROP COLUMN retake;
