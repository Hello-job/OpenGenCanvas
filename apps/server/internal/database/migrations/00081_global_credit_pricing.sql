-- +goose Up
INSERT INTO platform_settings (key, value) VALUES
  ('credit_pricing', '{"cnyPerCredit":"0.03","markupPercent":""}');

-- +goose Down
DELETE FROM platform_setting_audits WHERE setting_key = 'credit_pricing';
DELETE FROM platform_settings WHERE key = 'credit_pricing';
