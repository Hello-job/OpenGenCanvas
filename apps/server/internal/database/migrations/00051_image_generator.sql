-- +goose Up
ALTER TABLE image_tasks ADD COLUMN source text NOT NULL DEFAULT '' CHECK (source IN ('', 'image-generator'));
ALTER TABLE image_tasks ALTER COLUMN node_id DROP NOT NULL;
ALTER TABLE image_tasks ADD CONSTRAINT image_tool_identity CHECK (
  (source = 'image-generator' AND kind = 'image' AND canvas_id IS NULL AND node_id IS NULL)
  OR (source = '' AND node_id IS NOT NULL)
);
CREATE INDEX image_tasks_tool_history ON image_tasks(scope_id, created_at DESC, id DESC) WHERE source = 'image-generator';
CREATE TABLE image_tool_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  scope_id text NOT NULL REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED,
  request_hash text NOT NULL,
  task_ids jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
CREATE TABLE tool_image_upload_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  scope_id text NOT NULL REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED,
  request_hash text NOT NULL,
  asset_id uuid NOT NULL REFERENCES image_assets(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);

-- +goose Down
-- Refuse rollback while independent tool tasks exist; never synthesize canvas identities.
ALTER TABLE image_tasks ALTER COLUMN node_id SET NOT NULL;
DROP TABLE tool_image_upload_requests;
DROP TABLE image_tool_requests;
DROP INDEX image_tasks_tool_history;
ALTER TABLE image_tasks DROP CONSTRAINT image_tool_identity;
ALTER TABLE image_tasks DROP COLUMN source;
