-- +goose Up
ALTER TABLE audio_assets ADD COLUMN duration_ms bigint NOT NULL DEFAULT 0 CHECK (duration_ms >= 0);

-- +goose Down
ALTER TABLE audio_assets DROP COLUMN duration_ms;
