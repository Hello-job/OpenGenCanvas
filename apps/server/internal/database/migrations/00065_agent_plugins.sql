-- +goose Up
CREATE TABLE plugin_settings (
  id text PRIMARY KEY CHECK (id <> ''),
  enabled boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0)
);
INSERT INTO plugin_settings (id) VALUES ('feishu');
CREATE TABLE plugin_installations (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plugin_id text NOT NULL REFERENCES plugin_settings(id),
  installed boolean NOT NULL DEFAULT true,
  enabled boolean NOT NULL DEFAULT false,
  tools jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(tools) = 'array'),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  generation bigint NOT NULL DEFAULT 1 CHECK (generation > 0),
  PRIMARY KEY (user_id, plugin_id),
  CHECK (installed OR NOT enabled)
);
-- Preserve existing users' choices; effective provider capabilities are intersected at runtime.
INSERT INTO plugin_installations (user_id, plugin_id, enabled, tools)
SELECT user_id, 'feishu', true,
  '["feishu_connection","feishu_read_document","feishu_search_documents","feishu_list_files"]'::jsonb
FROM feishu_connections;
ALTER TABLE feishu_connections ADD COLUMN grant_generation bigint NOT NULL DEFAULT 1;
ALTER TABLE agent_sessions ADD COLUMN plugin_ids jsonb
  CHECK (plugin_ids IS NULL OR jsonb_typeof(plugin_ids) IN ('array', 'null'));

-- +goose Down
ALTER TABLE agent_sessions DROP COLUMN plugin_ids;
ALTER TABLE feishu_connections DROP COLUMN grant_generation;
DROP TABLE plugin_installations;
DROP TABLE plugin_settings;
