-- +goose Up
ALTER TABLE provider_connections ADD COLUMN encrypted_headers bytea;
ALTER TABLE provider_connections ADD COLUMN request_timeout_seconds integer NOT NULL DEFAULT 120 CHECK (request_timeout_seconds BETWEEN 10 AND 600);
ALTER TABLE provider_connections ADD COLUMN concurrency_limit integer NOT NULL DEFAULT 2 CHECK (concurrency_limit BETWEEN 1 AND 32);
ALTER TABLE published_models ADD COLUMN parameter_overrides jsonb NOT NULL DEFAULT '{}';

-- +goose Down
ALTER TABLE published_models DROP COLUMN parameter_overrides;
ALTER TABLE provider_connections DROP COLUMN concurrency_limit;
ALTER TABLE provider_connections DROP COLUMN request_timeout_seconds;
ALTER TABLE provider_connections DROP COLUMN encrypted_headers;
