-- +goose Up
CREATE TABLE studio_projects (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 128),
  revision bigint NOT NULL DEFAULT 0,
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX studio_projects_user ON studio_projects(user_id,updated_at DESC) WHERE deleted_at IS NULL;
CREATE TABLE studio_assets (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  project_id uuid NOT NULL REFERENCES studio_projects(id),
  name text NOT NULL,
  content_type text NOT NULL,
  byte_size bigint NOT NULL,
  width integer NOT NULL DEFAULT 0,
  height integer NOT NULL DEFAULT 0,
  storage_profile_id uuid,
  storage_backend text NOT NULL,
  storage_key text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_assets_project ON studio_assets(user_id,project_id,created_at);
CREATE TABLE studio_receipts (
  user_id text NOT NULL REFERENCES users(id),
  request_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES studio_projects(id),
  input_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,request_id)
);
ALTER TABLE agent_sessions ADD COLUMN studio_project_id uuid REFERENCES studio_projects(id);
CREATE UNIQUE INDEX agent_studio_conversation ON agent_sessions(user_id,studio_project_id) WHERE studio_project_id IS NOT NULL;
ALTER TABLE agent_sessions ADD CONSTRAINT agent_exclusive_studio_scope CHECK (studio_project_id IS NULL OR director_canvas_id IS NULL);

-- +goose Down
ALTER TABLE agent_sessions DROP CONSTRAINT agent_exclusive_studio_scope;
DROP INDEX agent_studio_conversation;
ALTER TABLE agent_sessions DROP COLUMN studio_project_id;
DROP TABLE studio_receipts;
DROP TABLE studio_assets;
DROP TABLE studio_projects;
