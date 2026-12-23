-- +goose Up
-- Existing grants retain their original manual authority. Only a fresh consent
-- grants automatic execution; accepted runs freeze their execution owner.
ALTER TABLE agent_oauth_grants ADD COLUMN automatic_execution boolean NOT NULL DEFAULT false;
ALTER TABLE agent_runs ADD COLUMN execution_source text NOT NULL DEFAULT 'web'
  CHECK (execution_source IN ('web', 'connector'));

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agent_runs WHERE execution_source = 'connector'
    AND status IN ('queued','running','waiting_input','waiting_approval','waiting_external')) THEN
    RAISE EXCEPTION 'Stop external Agent runs before rolling back';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE agent_runs DROP COLUMN execution_source;
ALTER TABLE agent_oauth_grants DROP COLUMN automatic_execution;
