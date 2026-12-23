-- +goose Up
ALTER TABLE published_models ADD COLUMN admin_managed boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE published_models DROP COLUMN admin_managed;
