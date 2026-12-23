-- +goose Up
CREATE TABLE tool_video_upload_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  scope_id text NOT NULL REFERENCES resource_scopes(id) DEFERRABLE INITIALLY DEFERRED,
  request_hash text NOT NULL,
  asset_id uuid NOT NULL REFERENCES video_assets(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);

-- +goose Down
DROP TABLE tool_video_upload_requests;
