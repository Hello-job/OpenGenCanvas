-- +goose Up
ALTER TABLE agent_sessions ADD COLUMN internal boolean NOT NULL DEFAULT false;
CREATE TABLE agent_code_projects (
 id uuid PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 session_id uuid NOT NULL REFERENCES agent_sessions(id),
 title text NOT NULL,
 revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_delegations (
 id uuid PRIMARY KEY,
 parent_run_id uuid NOT NULL REFERENCES agent_runs(id),
 step_id bigint NOT NULL UNIQUE REFERENCES agent_steps(id),
 child_run_id uuid NOT NULL UNIQUE REFERENCES agent_runs(id),
 project_id uuid NOT NULL REFERENCES agent_code_projects(id),
 input_hash text NOT NULL,
 title text NOT NULL,
 brief text NOT NULL,
 inputs jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(parent_run_id,input_hash)
);
CREATE TABLE agent_code_versions (
 project_id uuid NOT NULL REFERENCES agent_code_projects(id),
 revision bigint NOT NULL CHECK (revision > 0),
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 readme text NOT NULL,
 program jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,revision)
);
CREATE TABLE agent_code_executions (
 step_id bigint PRIMARY KEY REFERENCES agent_steps(id),
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 project_id uuid NOT NULL REFERENCES agent_code_projects(id),
 revision bigint NOT NULL,
 status text NOT NULL CHECK (status IN ('running','succeeded','failed','uncertain')),
 files jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,revision) REFERENCES agent_code_versions(project_id,revision)
);
CREATE TABLE agent_code_publications (
 id uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 project_id uuid NOT NULL REFERENCES agent_code_projects(id),
 revision bigint NOT NULL,
 execution_step_id bigint NOT NULL REFERENCES agent_code_executions(step_id),
 files jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(run_id,project_id,revision),
 FOREIGN KEY(project_id,revision) REFERENCES agent_code_versions(project_id,revision)
);
ALTER TABLE agent_interactions
 ADD COLUMN kind text NOT NULL DEFAULT 'question',
 ADD COLUMN subject jsonb NOT NULL DEFAULT '{}';
CREATE TABLE agent_explicit_memories (
 id uuid PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 scope text NOT NULL CHECK (scope IN ('user','canvas')),
 canvas_key text NOT NULL DEFAULT '',
 content text NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
 deleted boolean NOT NULL DEFAULT false,
 source_run_id uuid NOT NULL REFERENCES agent_runs(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((scope='user' AND canvas_key='') OR (scope='canvas' AND canvas_key<>''))
);
CREATE INDEX agent_explicit_memories_owner ON agent_explicit_memories(user_id,scope,canvas_key);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM agent_delegations) OR EXISTS(SELECT 1 FROM agent_explicit_memories) THEN
  RAISE EXCEPTION 'Archive orchestration data before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE agent_explicit_memories;
ALTER TABLE agent_interactions DROP COLUMN kind, DROP COLUMN subject;
DROP TABLE agent_code_publications;
DROP TABLE agent_code_executions;
DROP TABLE agent_code_versions;
DROP TABLE agent_delegations;
DROP TABLE agent_code_projects;
ALTER TABLE agent_sessions DROP COLUMN internal;
