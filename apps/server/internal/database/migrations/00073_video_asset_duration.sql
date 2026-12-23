-- +goose Up
ALTER TABLE video_assets ADD COLUMN duration_ms bigint NOT NULL DEFAULT 0 CHECK (duration_ms >= 0);

-- +goose Down
ALTER TABLE video_assets DROP COLUMN duration_ms;
