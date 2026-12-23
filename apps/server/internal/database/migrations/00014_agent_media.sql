-- +goose Up
ALTER TABLE agent_sessions ADD COLUMN media_options jsonb NOT NULL DEFAULT '{"permissionMode":"manual"}';
ALTER TABLE agent_runs ADD COLUMN media_options jsonb NOT NULL DEFAULT '{"permissionMode":"manual"}';
ALTER TABLE image_tasks ADD COLUMN kind text NOT NULL DEFAULT 'image' CHECK (kind IN ('image','video'));
CREATE TABLE video_assets (
 id uuid PRIMARY KEY,
 task_id uuid NOT NULL UNIQUE REFERENCES image_tasks(id),
 user_id text NOT NULL REFERENCES users(id),
 storage_backend text NOT NULL DEFAULT 'local' CHECK(storage_backend='local'),
 storage_key text NOT NULL UNIQUE,
 content_type text NOT NULL CHECK(content_type='video/mp4'),
 byte_size bigint NOT NULL CHECK(byte_size>0 AND byte_size<=268435456),
 width integer NOT NULL CHECK(width>0),
 height integer NOT NULL CHECK(height>0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_media_requests (
 id uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 session_id uuid NOT NULL REFERENCES agent_sessions(id),
 user_id text NOT NULL REFERENCES users(id),
 step_id bigint NOT NULL UNIQUE REFERENCES agent_steps(id),
 kind text NOT NULL CHECK(kind IN ('image','video')),
 model_id uuid NOT NULL REFERENCES published_models(id),
 model_revision text NOT NULL,
 model_name text NOT NULL,
 prompt text NOT NULL,
 parameters jsonb NOT NULL,
 permission_mode text NOT NULL CHECK(permission_mode IN ('manual','automatic')),
 status text NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled')),
 revision bigint NOT NULL DEFAULT 1,
 generation_task_id uuid UNIQUE REFERENCES image_tasks(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_media_session ON agent_media_requests(user_id,session_id,created_at);
-- +goose Down
DROP TABLE agent_media_requests;
DROP TABLE video_assets;
ALTER TABLE image_tasks DROP COLUMN kind;
ALTER TABLE agent_runs DROP COLUMN media_options;
ALTER TABLE agent_sessions DROP COLUMN media_options;
