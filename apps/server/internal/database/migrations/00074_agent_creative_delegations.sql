-- +goose Up
ALTER TABLE agent_delegations
 ALTER COLUMN project_id DROP NOT NULL,
 ADD COLUMN draft_artifact_id uuid UNIQUE REFERENCES agent_artifacts(id),
 ADD COLUMN adopted_artifact_id uuid UNIQUE REFERENCES agent_artifacts(id),
 ADD CONSTRAINT agent_delegations_artifact_scope CHECK (
  (project_id IS NULL OR draft_artifact_id IS NULL) AND
  (adopted_artifact_id IS NULL OR draft_artifact_id IS NOT NULL)
 );

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM agent_delegations WHERE project_id IS NULL) THEN
  RAISE EXCEPTION 'Archive creative delegations before rollback';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE agent_delegations
 DROP CONSTRAINT agent_delegations_artifact_scope,
 DROP COLUMN adopted_artifact_id,
 DROP COLUMN draft_artifact_id,
 ALTER COLUMN project_id SET NOT NULL;
