-- +goose Up
ALTER TABLE users ADD COLUMN agent_run_limit bigint
  CHECK (agent_run_limit BETWEEN 1 AND 9000000000000000);

-- +goose Down
ALTER TABLE users DROP COLUMN agent_run_limit;
