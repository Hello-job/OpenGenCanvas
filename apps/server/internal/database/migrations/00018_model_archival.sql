-- +goose Up
ALTER TABLE published_models ADD COLUMN archived_at timestamptz;
DROP INDEX published_models_media_binding;
DROP INDEX published_models_chat_binding;
CREATE UNIQUE INDEX published_models_media_binding ON published_models (connection_id, template_id)
 WHERE upstream_model IS NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX published_models_chat_binding ON published_models (connection_id, upstream_model)
 WHERE upstream_model IS NOT NULL AND archived_at IS NULL;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM published_models WHERE archived_at IS NOT NULL) THEN
  RAISE EXCEPTION 'archived model history prevents rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP INDEX published_models_media_binding;
DROP INDEX published_models_chat_binding;
CREATE UNIQUE INDEX published_models_media_binding ON published_models (connection_id, template_id)
 WHERE upstream_model IS NULL;
CREATE UNIQUE INDEX published_models_chat_binding ON published_models (connection_id, upstream_model)
 WHERE upstream_model IS NOT NULL;
ALTER TABLE published_models DROP COLUMN archived_at;
