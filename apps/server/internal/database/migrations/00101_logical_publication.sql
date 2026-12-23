-- +goose Up
ALTER TABLE logical_model_revisions
  ADD COLUMN presentation jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN overrides jsonb NOT NULL DEFAULT '{}'::jsonb;
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM logical_model_revisions WHERE presentation <> '{}' OR overrides <> '{}') THEN
    RAISE EXCEPTION 'Keep the publication settings for existing revisions';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE logical_model_revisions DROP COLUMN presentation, DROP COLUMN overrides;
