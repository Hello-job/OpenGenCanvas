-- +goose Up
-- Immutable, content-addressed packages shared by runs. Old encrypted snapshots remain readable.
CREATE TABLE creative_skill_packages (
 digest text PRIMARY KEY CHECK (digest ~ '^sha256:[0-9a-f]{64}$'),
 archive bytea NOT NULL CHECK (octet_length(archive) <= 67108864),
 created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE agent_media_requests DROP CONSTRAINT agent_media_requests_kind_check;
ALTER TABLE agent_media_requests ADD CONSTRAINT agent_media_requests_kind_check CHECK(kind IN ('image','video','audio'));
ALTER TABLE agent_media_requests ADD COLUMN audio_mode text NOT NULL DEFAULT '';
ALTER TABLE agent_media_requests ADD COLUMN voice_id text NOT NULL DEFAULT '';

CREATE TABLE agent_skill_outputs (
 id uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
 session_id uuid NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 step_id bigint NOT NULL REFERENCES agent_steps(id) ON DELETE CASCADE,
 path text NOT NULL,
 byte_size bigint NOT NULL CHECK (byte_size BETWEEN 0 AND 33554432),
 data bytea NOT NULL,
 UNIQUE (step_id, path),
 CHECK (octet_length(data) = byte_size)
);
CREATE INDEX agent_skill_outputs_user ON agent_skill_outputs(user_id);

-- +goose Down
DROP TABLE agent_skill_outputs;
ALTER TABLE agent_media_requests DROP COLUMN voice_id;
ALTER TABLE agent_media_requests DROP COLUMN audio_mode;
ALTER TABLE agent_media_requests DROP CONSTRAINT agent_media_requests_kind_check;
ALTER TABLE agent_media_requests ADD CONSTRAINT agent_media_requests_kind_check CHECK(kind IN ('image','video'));
DROP TABLE creative_skill_packages;
