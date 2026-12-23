-- +goose Up
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax','metaso'));

-- +goose Down
-- Existing connections must be removed explicitly before rolling back; never discard encrypted settings.
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax'));
