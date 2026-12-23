-- +goose Up
-- Existing consent keeps its original resource boundary. New account consent
-- and explicit upgrades opt in without changing tokens or execution permission.
ALTER TABLE agent_oauth_grants ADD COLUMN account_access boolean NOT NULL DEFAULT false;
ALTER TABLE agent_oauth_grants ADD CONSTRAINT agent_oauth_grants_resource_scope
  CHECK (NOT account_access OR canvas_id IS NULL);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agent_oauth_grants
    WHERE account_access AND revoked_at IS NULL AND expires_at > now()) THEN
    RAISE EXCEPTION 'Revoke account-scoped Agent connections before rolling back';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE agent_oauth_grants DROP CONSTRAINT agent_oauth_grants_resource_scope;
ALTER TABLE agent_oauth_grants DROP COLUMN account_access;
