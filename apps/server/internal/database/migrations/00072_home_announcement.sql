-- +goose Up
INSERT INTO platform_settings (key) VALUES ('announcement');

-- +goose Down
DELETE FROM platform_setting_audits WHERE setting_key = 'announcement';
DELETE FROM platform_settings WHERE key = 'announcement';
