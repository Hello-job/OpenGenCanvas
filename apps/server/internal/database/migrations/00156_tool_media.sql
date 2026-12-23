-- +goose Up
INSERT INTO platform_settings (key) VALUES ('tool_media');

-- +goose Down
DELETE FROM platform_setting_audits WHERE setting_key = 'tool_media';
DELETE FROM platform_settings WHERE key = 'tool_media';
