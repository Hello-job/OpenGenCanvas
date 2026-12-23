-- +goose Up
-- Preserve the public identity and existing order/price foreign keys for both selection types.
ALTER TABLE published_models
  ALTER COLUMN connection_id DROP NOT NULL,
  ADD COLUMN direct_visible boolean NOT NULL DEFAULT true,
  ADD CONSTRAINT published_model_identity CHECK ((template_id = 'logical') = (connection_id IS NULL));

CREATE TABLE logical_model_revisions (
  model_id uuid NOT NULL REFERENCES published_models(id),
  version bigint NOT NULL CHECK (version > 0),
  name text NOT NULL,
  enabled boolean NOT NULL,
  price_policy text NOT NULL CHECK (price_policy IN ('unified','channel')),
  capability jsonb NOT NULL,
  revision text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (model_id, version)
);
CREATE TABLE logical_model_routes (
  model_id uuid NOT NULL,
  version bigint NOT NULL,
  channel_model_id uuid NOT NULL REFERENCES published_models(id),
  priority integer NOT NULL CHECK (priority BETWEEN 0 AND 1000),
  weight integer NOT NULL CHECK (weight BETWEEN 1 AND 1000),
  enabled boolean NOT NULL,
  PRIMARY KEY (model_id,version,channel_model_id),
  FOREIGN KEY (model_id,version) REFERENCES logical_model_revisions(model_id,version),
  CHECK (model_id <> channel_model_id)
);
CREATE INDEX logical_routes_by_channel ON logical_model_routes(channel_model_id);
ALTER TABLE credit_execution_charges
  ADD COLUMN channel_model_id uuid REFERENCES published_models(id),
  ADD COLUMN channel_snapshot jsonb,
  ADD COLUMN route_attempt integer NOT NULL DEFAULT 0;
ALTER TABLE credit_quotes ADD COLUMN channel_model_id uuid REFERENCES published_models(id);

-- +goose Down
-- Existing logical identities or routed orders require dual-read workers.
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM logical_model_revisions)
    OR EXISTS (SELECT 1 FROM published_models WHERE NOT direct_visible) THEN
    RAISE EXCEPTION 'Retain dual-read schema while logical models or hidden channels exist';
  END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE credit_quotes DROP COLUMN channel_model_id;
ALTER TABLE credit_execution_charges DROP COLUMN channel_model_id, DROP COLUMN channel_snapshot, DROP COLUMN route_attempt;
DROP TABLE logical_model_routes;
DROP TABLE logical_model_revisions;
ALTER TABLE published_models DROP CONSTRAINT published_model_identity,
  DROP COLUMN direct_visible, ALTER COLUMN connection_id SET NOT NULL;
