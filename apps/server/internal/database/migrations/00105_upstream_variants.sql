-- +goose Up
ALTER TABLE published_models ADD COLUMN upstream_variants jsonb
  CHECK (jsonb_typeof(upstream_variants) = 'array');

-- +goose Down
ALTER TABLE published_models DROP COLUMN upstream_variants;
