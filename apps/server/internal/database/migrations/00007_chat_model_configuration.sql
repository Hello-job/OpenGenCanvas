-- +goose Up
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK (provider IN ('apimart', 'volcengine', 'openai-compatible'));

ALTER TABLE published_models ADD COLUMN upstream_model text;
ALTER TABLE published_models ADD COLUMN chat_config jsonb;
ALTER TABLE published_models ADD CONSTRAINT published_models_chat_configuration_check CHECK (
  (template_id = 'openai-compatible:chat' AND upstream_model IS NOT NULL
    AND length(upstream_model) BETWEEN 1 AND 256 AND upstream_model = btrim(upstream_model)
    AND upstream_model !~ '[[:space:][:cntrl:]]' AND chat_config IS NOT NULL
    AND jsonb_typeof(chat_config) = 'object')
  OR (template_id <> 'openai-compatible:chat' AND upstream_model IS NULL AND chat_config IS NULL)
);
ALTER TABLE published_models DROP CONSTRAINT published_models_connection_id_template_id_key;
CREATE UNIQUE INDEX published_models_media_binding ON published_models (connection_id, template_id)
  WHERE upstream_model IS NULL;
CREATE UNIQUE INDEX published_models_chat_binding ON published_models (connection_id, upstream_model)
  WHERE upstream_model IS NOT NULL;

-- +goose Down
-- Refuse rollback while configured chat data exists; never silently delete it.
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK (provider IN ('apimart', 'volcengine'));
ALTER TABLE published_models ADD CONSTRAINT published_models_connection_id_template_id_key
  UNIQUE (connection_id, template_id);
DROP INDEX published_models_chat_binding;
DROP INDEX published_models_media_binding;
ALTER TABLE published_models DROP CONSTRAINT published_models_chat_configuration_check;
ALTER TABLE published_models DROP COLUMN chat_config;
ALTER TABLE published_models DROP COLUMN upstream_model;
