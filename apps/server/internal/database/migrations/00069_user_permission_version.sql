-- +goose Up
ALTER TABLE users ADD COLUMN permission_version bigint NOT NULL DEFAULT 1 CHECK (permission_version > 0);

-- +goose Down
ALTER TABLE users DROP COLUMN permission_version;
