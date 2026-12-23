-- +goose Up
CREATE TABLE model_supplier_cost_drafts (
  model_id uuid PRIMARY KEY REFERENCES published_models(id),
  template_revision text NOT NULL,
  connection_id uuid NOT NULL REFERENCES provider_connections(id),
  connection_version bigint NOT NULL,
  tiers jsonb NOT NULL CHECK (jsonb_typeof(tiers) = 'array'),
  checked_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE model_supplier_cost_drafts;
