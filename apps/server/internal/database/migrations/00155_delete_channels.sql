-- +goose Up
ALTER TABLE provider_connections ADD COLUMN deleted_at timestamptz;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_deletion_state CHECK (
  deleted_at IS NULL OR (NOT enabled AND octet_length(encrypted_key) = 0 AND encrypted_headers IS NULL)
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM provider_connections WHERE deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Preserve deleted channel history before downgrade';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_deletion_state;
ALTER TABLE provider_connections DROP COLUMN deleted_at;
