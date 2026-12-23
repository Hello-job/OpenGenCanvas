-- +goose Up
ALTER TABLE agent_runs
 ADD COLUMN phase text NOT NULL DEFAULT 'queued' CHECK (phase IN ('queued','starting','model','thinking','responding','tool','stopping','finished')),
 ADD COLUMN event_cursor bigint NOT NULL DEFAULT 0 CHECK (event_cursor >= 0),
 ADD COLUMN root_run_id uuid,
 ADD COLUMN parent_run_id uuid,
 ADD COLUMN agent_id text NOT NULL DEFAULT 'main',
 ADD COLUMN task_id uuid,
 ADD COLUMN retry_of_run_id uuid,
 ADD COLUMN worker_attempt integer NOT NULL DEFAULT 0 CHECK (worker_attempt >= 0),
 ADD COLUMN worker_max_attempts integer NOT NULL DEFAULT 3 CHECK (worker_max_attempts > 0),
 ADD COLUMN started_at timestamptz,
 ADD COLUMN finished_at timestamptz,
 ADD COLUMN recovery_action text NOT NULL DEFAULT 'none' CHECK (recovery_action IN ('none','new_run','check_result'));
UPDATE agent_runs SET root_run_id = id, phase = CASE WHEN status = 'queued' THEN 'queued' WHEN status = 'running' AND stop_requested THEN 'stopping' WHEN status = 'running' THEN 'starting' ELSE 'finished' END,
 recovery_action = CASE WHEN status = 'uncertain' THEN 'check_result' WHEN status IN ('failed','cancelled','interrupted') THEN 'new_run' ELSE 'none' END;
ALTER TABLE agent_runs ALTER COLUMN root_run_id SET NOT NULL;
ALTER TABLE agent_steps
 ADD COLUMN name text NOT NULL DEFAULT '',
 ADD COLUMN outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending','success','error','cancelled','interrupted','uncertain')),
 ADD COLUMN error_code text NOT NULL DEFAULT '',
 ADD COLUMN attempt integer NOT NULL DEFAULT 1 CHECK (attempt > 0),
 ADD COLUMN max_attempts integer NOT NULL DEFAULT 1 CHECK (max_attempts > 0 AND attempt <= max_attempts),
 ADD COLUMN task_id uuid,
 ADD COLUMN started_at timestamptz,
 ADD COLUMN finished_at timestamptz;
UPDATE agent_steps SET outcome = CASE WHEN status = 'completed' THEN CASE WHEN result->>'isError' = 'true' THEN 'error' ELSE 'success' END WHEN status = 'rejected' THEN 'error' ELSE 'pending' END,
 error_code = CASE WHEN result->>'isError' = 'true' THEN COALESCE(result->'details'->>'error','agent_tool_failed') ELSE '' END;
UPDATE agent_steps s SET outcome = 'uncertain', error_code = 'agent_result_uncertain'
 FROM agent_runs r WHERE s.run_id = r.id AND s.kind = 'model' AND s.status IN ('sending','received')
 AND r.status NOT IN ('queued','running');
-- Legacy timestamps and worker attempts stay unknown/zero; no fabricated historical events.
CREATE TABLE agent_events (
 run_id uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
 sequence bigint NOT NULL CHECK (sequence > 0),
 session_id uuid NOT NULL,
 root_run_id uuid NOT NULL,
 parent_run_id uuid,
 agent_id text NOT NULL,
 task_id uuid,
 step_id bigint,
 attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
 type text NOT NULL,
 payload jsonb NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (run_id, sequence)
);

-- +goose Down
DROP TABLE agent_events;
ALTER TABLE agent_steps DROP COLUMN name, DROP COLUMN outcome, DROP COLUMN error_code, DROP COLUMN attempt, DROP COLUMN max_attempts, DROP COLUMN task_id, DROP COLUMN started_at, DROP COLUMN finished_at;
ALTER TABLE agent_runs DROP COLUMN phase, DROP COLUMN event_cursor, DROP COLUMN root_run_id, DROP COLUMN parent_run_id, DROP COLUMN agent_id, DROP COLUMN task_id, DROP COLUMN retry_of_run_id, DROP COLUMN worker_attempt, DROP COLUMN worker_max_attempts, DROP COLUMN started_at, DROP COLUMN finished_at, DROP COLUMN recovery_action;
