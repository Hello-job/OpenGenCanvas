-- +goose Up
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax','metaso','vidu'));

-- +goose Down
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax','metaso'));
