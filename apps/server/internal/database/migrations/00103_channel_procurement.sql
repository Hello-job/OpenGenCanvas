-- +goose Up
CREATE TABLE channel_cost_revisions (
  id uuid PRIMARY KEY,
  model_id uuid NOT NULL REFERENCES published_models(id),
  version bigint NOT NULL CHECK (version > 0),
  template_revision text NOT NULL,
  tiers jsonb NOT NULL CHECK (jsonb_typeof(tiers) = 'array' AND jsonb_array_length(tiers) <= 64),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(model_id, version)
);
CREATE TRIGGER channel_costs_immutable BEFORE UPDATE OR DELETE ON channel_cost_revisions
  FOR EACH ROW EXECUTE FUNCTION credit_immutable();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM channel_cost_revisions) THEN
    RAISE EXCEPTION 'Keep historical procurement revisions and frozen backup routes';
  END IF;
END $$;
-- +goose StatementEnd
DROP TABLE channel_cost_revisions;
