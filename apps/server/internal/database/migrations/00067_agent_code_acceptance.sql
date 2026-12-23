-- +goose Up
CREATE TABLE agent_code_requirements (
 id uuid PRIMARY KEY,
 root_run_id uuid NOT NULL UNIQUE REFERENCES agent_runs(id),
 user_id text NOT NULL REFERENCES users(id),
 source_message_id bigint NOT NULL REFERENCES agent_messages(id),
 revision bigint NOT NULL DEFAULT 1 CHECK (revision = 1),
 source text NOT NULL CHECK (source IN ('structured','directive')),
 encrypted_spec bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_deliverable_checks (
 id uuid PRIMARY KEY,
 requirement_id uuid NOT NULL REFERENCES agent_code_requirements(id),
 requirement_revision bigint NOT NULL CHECK (requirement_revision = 1),
 execution_step_id bigint NOT NULL REFERENCES agent_code_executions(step_id),
 project_id uuid NOT NULL,
 revision bigint NOT NULL,
 output_id uuid REFERENCES agent_skill_outputs(id),
 content_hash text NOT NULL,
 checker_revision text NOT NULL,
 status text NOT NULL CHECK (status IN ('passed','failed','error')),
 actual_bytes bigint NOT NULL,
 error_code text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,revision) REFERENCES agent_code_versions(project_id,revision),
 UNIQUE(requirement_id,execution_step_id,checker_revision)
);
CREATE TABLE agent_harness_feedback (
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 after_message_id bigint NOT NULL REFERENCES agent_messages(id),
 root_run_id uuid NOT NULL REFERENCES agent_runs(id),
 feedback text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(run_id,after_message_id)
);
CREATE INDEX agent_harness_feedback_root ON agent_harness_feedback(root_run_id);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM agent_code_requirements) THEN
  RAISE EXCEPTION 'Archive code acceptance runs before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE agent_harness_feedback;
DROP TABLE agent_deliverable_checks;
DROP TABLE agent_code_requirements;
