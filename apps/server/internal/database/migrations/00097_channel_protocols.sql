-- +goose Up
ALTER TABLE provider_connections ADD COLUMN new_api_receipts boolean NOT NULL DEFAULT false;
ALTER TABLE provider_connections ADD COLUMN legacy_visibility_pending boolean NOT NULL DEFAULT false;
ALTER TABLE image_tasks
  ADD COLUMN synchronous boolean NOT NULL DEFAULT false,
  ADD COLUMN new_api_receipts boolean NOT NULL DEFAULT false;

-- Old encrypted snapshots predate protocol flags. Keep their dispatch and late billing semantics.
UPDATE provider_connections SET new_api_receipts = true, legacy_visibility_pending = true WHERE id='75202a4d-b91c-41fd-91a9-03edd729a502';
UPDATE image_tasks SET synchronous = true, new_api_receipts = true
  WHERE connection_id='75202a4d-b91c-41fd-91a9-03edd729a502' AND kind='image';

-- Different installations can issue identical request IDs.
ALTER TABLE agent_steps ADD COLUMN receipt_connection_id uuid REFERENCES provider_connections(id);
UPDATE agent_steps st SET receipt_connection_id=r.connection_id
  FROM agent_runs r WHERE r.id=st.run_id AND st.gateway_request_id IS NOT NULL;
DROP INDEX agent_steps_gateway_request;
CREATE UNIQUE INDEX agent_steps_gateway_request ON agent_steps(receipt_connection_id,gateway_request_id)
  WHERE gateway_request_id IS NOT NULL;
DROP INDEX image_tasks_gateway_receipt;
CREATE UNIQUE INDEX image_tasks_gateway_receipt ON image_tasks(connection_id,upstream_task_id)
  WHERE synchronous AND new_api_receipts AND upstream_task_id <> '';

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM image_tasks WHERE synchronous AND connection_id <> '75202a4d-b91c-41fd-91a9-03edd729a502')
    OR EXISTS (SELECT 1 FROM provider_connections WHERE new_api_receipts AND id <> '75202a4d-b91c-41fd-91a9-03edd729a502')
    OR EXISTS (SELECT 1 FROM published_models WHERE custom_media->>'protocol'='chat-image') THEN
    RAISE EXCEPTION 'Channel protocol settings or synchronous tasks require migration 00097';
  END IF;
END $$;
-- +goose StatementEnd
DROP INDEX image_tasks_gateway_receipt;
CREATE UNIQUE INDEX image_tasks_gateway_receipt ON image_tasks(upstream_task_id)
  WHERE connection_id='75202a4d-b91c-41fd-91a9-03edd729a502' AND kind='image' AND upstream_task_id <> '';
DROP INDEX agent_steps_gateway_request;
CREATE UNIQUE INDEX agent_steps_gateway_request ON agent_steps(gateway_request_id) WHERE gateway_request_id IS NOT NULL;
ALTER TABLE agent_steps DROP COLUMN receipt_connection_id;
ALTER TABLE image_tasks DROP COLUMN synchronous, DROP COLUMN new_api_receipts;
ALTER TABLE provider_connections DROP COLUMN new_api_receipts, DROP COLUMN legacy_visibility_pending;
