-- +goose Up
ALTER TABLE model_supplier_cost_drafts ADD COLUMN copied boolean NOT NULL DEFAULT false;
-- +goose Down
ALTER TABLE model_supplier_cost_drafts DROP COLUMN copied;
