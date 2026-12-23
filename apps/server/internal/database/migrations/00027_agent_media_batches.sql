-- +goose Up
-- A batch tool call owns multiple requests; each request remains independently
-- idempotent through its primary key and unique generation_task_id.
ALTER TABLE agent_media_requests DROP CONSTRAINT agent_media_requests_step_id_key;
CREATE INDEX agent_media_step ON agent_media_requests(step_id);

-- +goose Down
-- Restoring the former contract must fail rather than discard existing batches.
DROP INDEX agent_media_step;
ALTER TABLE agent_media_requests ADD CONSTRAINT agent_media_requests_step_id_key UNIQUE(step_id);
