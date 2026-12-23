-- +goose Up
ALTER TABLE agent_steps ADD COLUMN reasoning_text text NOT NULL DEFAULT '';
ALTER TABLE agent_steps ADD CONSTRAINT agent_steps_reasoning_limit CHECK (octet_length(reasoning_text) <= 32000);

-- +goose Down
ALTER TABLE agent_steps DROP CONSTRAINT agent_steps_reasoning_limit;
ALTER TABLE agent_steps DROP COLUMN reasoning_text;
