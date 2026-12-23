-- +goose Up
ALTER TABLE agent_sessions
 ADD COLUMN todo_revision bigint NOT NULL DEFAULT 0 CHECK (todo_revision >= 0),
 ADD COLUMN todo_run_id uuid,
 ADD COLUMN todo_event_cursor bigint NOT NULL DEFAULT 0 CHECK (todo_event_cursor >= 0);
CREATE TABLE agent_todos (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
 title text NOT NULL,
 status text NOT NULL CHECK (status IN ('pending','in_progress','completed','blocked','failed','cancelled','skipped')),
 position integer NOT NULL CHECK (position >= 0 AND position < 32),
 version bigint NOT NULL CHECK (version > 0),
 attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
 agent_id text NOT NULL DEFAULT 'main',
 requires_artifact boolean NOT NULL DEFAULT false,
 depends_on jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(depends_on) = 'array'),
 summary text NOT NULL DEFAULT '',
 artifact_id uuid,
 created_run_id uuid NOT NULL,
 updated_run_id uuid NOT NULL,
 active_run_id uuid,
 last_step_id bigint,
 started_at timestamptz,
 finished_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((status = 'in_progress') = (active_run_id IS NOT NULL))
);
CREATE INDEX agent_todos_session ON agent_todos(session_id, position, id);
CREATE UNIQUE INDEX agent_todos_active ON agent_todos(session_id) WHERE status = 'in_progress';

-- +goose Down
DROP TABLE agent_todos;
ALTER TABLE agent_sessions DROP COLUMN todo_revision, DROP COLUMN todo_run_id, DROP COLUMN todo_event_cursor;
