-- +goose Up
ALTER TABLE model_supplier_cost_drafts ADD COLUMN source jsonb
  CHECK (source IS NULL OR jsonb_typeof(source) = 'object');

-- +goose Down
ALTER TABLE model_supplier_cost_drafts DROP COLUMN source;
