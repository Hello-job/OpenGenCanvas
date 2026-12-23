-- +goose Up
CREATE TABLE agent_sessions (
 id uuid PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 model_id uuid NOT NULL REFERENCES published_models(id),
 revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_sessions_owner ON agent_sessions(user_id, updated_at DESC, id);
CREATE TABLE agent_runs (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES agent_sessions(id),
 user_id text NOT NULL REFERENCES users(id),
 request_id uuid NOT NULL,
 input_hash text NOT NULL,
 turn bigint NOT NULL,
 model_id uuid NOT NULL REFERENCES published_models(id),
 model_revision text NOT NULL,
 connection_id uuid NOT NULL REFERENCES provider_connections(id),
 encrypted_snapshot bytea NOT NULL,
 status text NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled','interrupted','uncertain')),
 error_code text NOT NULL DEFAULT '',
 stop_requested boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id, request_id), UNIQUE(session_id,turn)
);
CREATE UNIQUE INDEX agent_runs_active ON agent_runs(session_id) WHERE status IN ('queued','running');
CREATE INDEX agent_runs_connection ON agent_runs(connection_id) WHERE status = 'running';
CREATE TABLE agent_messages (
 id bigserial PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 role text NOT NULL CHECK (role IN ('user','assistant','toolResult')),
 content jsonb NOT NULL,
 encrypted_private bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_messages_run ON agent_messages(run_id,id);
CREATE TABLE agent_steps (
 id bigserial PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 kind text NOT NULL CHECK (kind IN ('model','tool')),
 call_id text NOT NULL,
 input_hash text NOT NULL,
 status text NOT NULL CHECK (status IN ('sending','received','completed','rejected')),
 result jsonb,
 usage jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(run_id,kind,call_id)
);
CREATE TABLE agent_artifacts (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES agent_sessions(id),
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 title text NOT NULL,
 content text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_artifacts_session ON agent_artifacts(session_id,created_at,id);

-- +goose Down
DROP TABLE agent_artifacts;
DROP TABLE agent_steps;
DROP TABLE agent_messages;
DROP TABLE agent_runs;
DROP TABLE agent_sessions;
