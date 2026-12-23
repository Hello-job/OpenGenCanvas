-- +goose Up
ALTER TABLE audio_assets DROP CONSTRAINT audio_assets_content_type_check;
ALTER TABLE audio_assets ADD CONSTRAINT audio_assets_content_type_check CHECK(content_type IN ('audio/mpeg','audio/wav'));

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM audio_assets WHERE content_type='audio/wav') THEN
  RAISE EXCEPTION 'remove WAV assets before rollback';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE audio_assets DROP CONSTRAINT audio_assets_content_type_check;
ALTER TABLE audio_assets ADD CONSTRAINT audio_assets_content_type_check CHECK(content_type='audio/mpeg');
