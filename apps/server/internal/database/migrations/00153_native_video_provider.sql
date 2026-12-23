-- +goose Up
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax','metaso','vidu','gemini'));

-- +goose Down
-- Fail without deleting configured channels or changing their protocol.
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax','metaso','vidu'));
