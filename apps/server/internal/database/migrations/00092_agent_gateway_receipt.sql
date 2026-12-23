-- +goose Up
ALTER TABLE agent_steps ADD COLUMN gateway_request_id text;
CREATE UNIQUE INDEX agent_steps_gateway_request ON agent_steps(gateway_request_id) WHERE gateway_request_id IS NOT NULL;

-- +goose Down
DROP INDEX agent_steps_gateway_request;
ALTER TABLE agent_steps DROP COLUMN gateway_request_id;
