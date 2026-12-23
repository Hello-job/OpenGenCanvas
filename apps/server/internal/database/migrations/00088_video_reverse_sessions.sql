-- +goose Up
ALTER TABLE agent_sessions ADD COLUMN video_reverse_asset_id uuid REFERENCES video_assets(id),
  ADD CONSTRAINT video_reverse_private CHECK (video_reverse_asset_id IS NULL OR internal);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agent_sessions WHERE video_reverse_asset_id IS NOT NULL) THEN
    RAISE EXCEPTION 'video reverse history prevents rollback';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE agent_sessions DROP CONSTRAINT video_reverse_private, DROP COLUMN video_reverse_asset_id;
