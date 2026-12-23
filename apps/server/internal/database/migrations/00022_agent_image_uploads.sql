-- +goose Up
CREATE TABLE agent_image_upload_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  request_hash text NOT NULL,
  asset_id uuid NOT NULL REFERENCES image_assets(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);

CREATE TABLE agent_files (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  content_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0 AND byte_size <= 20971520),
  text_content text NOT NULL CHECK (octet_length(text_content) <= 32768),
  parser_revision text NOT NULL,
  storage_profile_id uuid REFERENCES storage_profiles(id),
  storage_backend text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_files_owner ON agent_files(user_id, created_at);
CREATE TABLE agent_file_upload_requests (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  request_hash text NOT NULL,
  file_id uuid NOT NULL REFERENCES agent_files(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);

-- +goose Down
DROP TABLE agent_file_upload_requests;
DROP TABLE agent_files;
DROP TABLE agent_image_upload_requests;
