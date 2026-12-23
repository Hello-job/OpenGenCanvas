-- +goose Up
ALTER TABLE agent_runs DROP CONSTRAINT agent_runs_status_check;
ALTER TABLE agent_runs ADD CONSTRAINT agent_runs_status_check CHECK (status IN ('queued','running','waiting_input','waiting_approval','waiting_external','blocked','succeeded','failed','cancelled','interrupted','uncertain'));
DROP INDEX agent_runs_active;
CREATE UNIQUE INDEX agent_runs_active ON agent_runs(session_id) WHERE status IN ('queued','running','waiting_input','waiting_approval','waiting_external');
ALTER TABLE agent_runs
 ADD COLUMN execution_generation bigint NOT NULL DEFAULT 0,
 ADD COLUMN execution_milliseconds bigint NOT NULL DEFAULT 0,
 ADD COLUMN segment_started_at timestamptz,
 ADD COLUMN wait_kind text NOT NULL DEFAULT '',
 ADD COLUMN wait_step_id bigint,
 ADD COLUMN wait_ids jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN wait_expires_at timestamptz;
ALTER TABLE agent_steps ADD COLUMN preview_text text NOT NULL DEFAULT '';
ALTER TABLE agent_events ADD COLUMN session_sequence bigint NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX agent_events_session_sequence ON agent_events(session_id,session_sequence) WHERE session_sequence > 0;
CREATE TABLE agent_session_event_cursors (
 session_id uuid PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE,
 sequence bigint NOT NULL DEFAULT 0
);
CREATE TABLE agent_interactions (
 id uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
 session_id uuid NOT NULL REFERENCES agent_sessions(id),
 user_id text NOT NULL REFERENCES users(id),
 step_id bigint NOT NULL UNIQUE REFERENCES agent_steps(id) ON DELETE CASCADE,
 questions jsonb NOT NULL,
 answers jsonb NOT NULL DEFAULT '[]',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','answered','cancelled','expired')),
 revision bigint NOT NULL DEFAULT 1,
 response_request_id uuid,
 response_hash text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 responded_at timestamptz
);
CREATE INDEX agent_interactions_session ON agent_interactions(session_id,created_at);

-- +goose Down
-- Do not silently discard a durable wait during rollback.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM agent_runs WHERE status IN ('waiting_input','waiting_approval','waiting_external','blocked')) THEN
  RAISE EXCEPTION 'Resolve agent waits before rolling back';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE agent_interactions;
DROP TABLE agent_session_event_cursors;
DROP INDEX agent_events_session_sequence;
ALTER TABLE agent_events DROP COLUMN session_sequence;
ALTER TABLE agent_steps DROP COLUMN preview_text;
ALTER TABLE agent_runs DROP COLUMN execution_generation, DROP COLUMN execution_milliseconds, DROP COLUMN segment_started_at, DROP COLUMN wait_kind, DROP COLUMN wait_step_id, DROP COLUMN wait_ids, DROP COLUMN wait_expires_at;
DROP INDEX agent_runs_active;
CREATE UNIQUE INDEX agent_runs_active ON agent_runs(session_id) WHERE status IN ('queued','running');
ALTER TABLE agent_runs DROP CONSTRAINT agent_runs_status_check;
ALTER TABLE agent_runs ADD CONSTRAINT agent_runs_status_check CHECK(status IN ('queued','running','succeeded','failed','cancelled','interrupted','uncertain'));
