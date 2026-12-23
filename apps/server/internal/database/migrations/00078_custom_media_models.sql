-- +goose Up
ALTER TABLE published_models ADD COLUMN custom_media jsonb,
  ADD CONSTRAINT published_models_custom_media_kind CHECK (
    (template_id LIKE 'custom:%') = (custom_media IS NOT NULL)
    AND (custom_media IS NULL OR jsonb_typeof(custom_media) = 'object')
  );

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM published_models WHERE custom_media IS NOT NULL) THEN
    RAISE EXCEPTION 'custom media bindings require migration 00078';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE published_models DROP CONSTRAINT published_models_custom_media_kind, DROP COLUMN custom_media;
