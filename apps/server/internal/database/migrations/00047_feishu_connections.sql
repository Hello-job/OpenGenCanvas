-- +goose Up
CREATE TABLE feishu_connections (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  app_id text NOT NULL,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  status text NOT NULL CHECK (status IN ('disconnected','connected','refreshing','reauth_required')),
  credentials text NOT NULL DEFAULT '',
  open_id text NOT NULL DEFAULT '',
  display_name text NOT NULL DEFAULT '',
  scopes text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL DEFAULT now(),
  refresh_deadline timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE feishu_oauth_requests (
  state_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash text NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  app_id text NOT NULL,
  connection_version bigint NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feishu_oauth_expiry ON feishu_oauth_requests(expires_at);
ALTER TABLE agent_files ADD COLUMN source jsonb;
CREATE TABLE feishu_document_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  canonical_url text NOT NULL,
  file_id uuid NOT NULL REFERENCES agent_files(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
-- +goose Down
DROP TABLE feishu_document_requests;
ALTER TABLE agent_files DROP COLUMN source;
DROP TABLE feishu_oauth_requests;
DROP TABLE feishu_connections;
