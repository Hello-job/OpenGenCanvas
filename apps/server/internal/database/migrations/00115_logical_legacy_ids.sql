-- +goose Up
ALTER TABLE logical_model_revisions ADD COLUMN legacy_ids jsonb
  CHECK (jsonb_typeof(legacy_ids) = 'array');

-- +goose Down
ALTER TABLE logical_model_revisions DROP COLUMN legacy_ids;
