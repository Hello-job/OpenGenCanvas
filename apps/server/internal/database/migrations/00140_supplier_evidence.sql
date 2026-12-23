-- +goose Up
CREATE TABLE supplier_cost_evidence (
 id bigserial PRIMARY KEY,
 charge_id uuid NOT NULL REFERENCES credit_execution_charges(id),
 attempt integer NOT NULL CHECK(attempt>0),
 channel_id text NOT NULL,
 currency text NOT NULL CHECK(currency IN ('CNY','USD','QUOTA')),
 amount text NOT NULL,
 evidence text NOT NULL,
 actor_id text NOT NULL,
 confirmed boolean NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(charge_id,attempt,confirmed,evidence)
);
CREATE INDEX supplier_evidence_latest ON supplier_cost_evidence(charge_id,attempt,id DESC) WHERE confirmed;
CREATE TRIGGER supplier_evidence_immutable BEFORE UPDATE OR DELETE ON supplier_cost_evidence
 FOR EACH ROW EXECUTE FUNCTION credit_immutable();
CREATE INDEX route_attempt_request ON model_route_attempts(channel_model_id,upstream_request_id)
 WHERE upstream_request_id<>'';
CREATE TRIGGER sales_changes_immutable BEFORE UPDATE OR DELETE ON sales_changes
 FOR EACH ROW EXECUTE FUNCTION credit_immutable();
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM supplier_cost_evidence) THEN
  RAISE EXCEPTION 'Preserve supplier cost evidence before downgrade';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER sales_changes_immutable ON sales_changes;
DROP INDEX route_attempt_request;
DROP TABLE supplier_cost_evidence;
