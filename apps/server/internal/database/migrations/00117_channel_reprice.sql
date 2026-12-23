-- +goose Up
-- Keep the signed quote unchanged. Archive every superseded sale and procurement
-- choice in the very same statement that installs its replacement.
CREATE TABLE credit_channel_reprices (
 charge_id uuid NOT NULL REFERENCES credit_execution_charges(id),
 attempt integer NOT NULL,
 price_snapshot jsonb NOT NULL,
 channel_snapshot jsonb NOT NULL,
 amount bigint,
 next_amount bigint,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(charge_id,attempt)
);
CREATE TRIGGER credit_channel_reprices_immutable BEFORE UPDATE OR DELETE ON credit_channel_reprices
 FOR EACH ROW EXECUTE FUNCTION credit_immutable();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION credit_execution_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable execution charge'; END IF;
 IF ROW(NEW.business_id,NEW.parent_business_id,NEW.scope_id,NEW.actor_id,NEW.source_member_id,NEW.model_id,
        NEW.template_revision,NEW.input_hash,NEW.kind,NEW.action,NEW.is_budget,NEW.mode,NEW.pricing_status,
        NEW.pricing_reason,NEW.quote_id)
 IS DISTINCT FROM ROW(OLD.business_id,OLD.parent_business_id,OLD.scope_id,OLD.actor_id,OLD.source_member_id,
        OLD.model_id,OLD.template_revision,OLD.input_hash,OLD.kind,OLD.action,OLD.is_budget,OLD.mode,
        OLD.pricing_status,OLD.pricing_reason,OLD.quote_id)
 THEN RAISE EXCEPTION 'immutable execution identity'; END IF;
 IF ROW(NEW.price_revision_id,NEW.price_snapshot,NEW.amount,NEW.channel_model_id,NEW.route_attempt)
 IS DISTINCT FROM ROW(OLD.price_revision_id,OLD.price_snapshot,OLD.amount,OLD.channel_model_id,OLD.route_attempt)
 THEN
  IF OLD.state<>'reserved' OR NEW.state<>'reserved' OR OLD.upstream_state NOT IN ('sent','not_sent')
     OR NEW.upstream_state<>'not_sent' OR OLD.supplier_bill IS NOT NULL OR NEW.supplier_bill IS NOT NULL
     OR NEW.route_attempt<>OLD.route_attempt+1 OR NEW.channel_model_id IS NULL OR OLD.channel_model_id IS NULL
     OR NEW.channel_model_id=OLD.channel_model_id OR NEW.channel_snapshot IS NULL
     OR (NEW.amount IS NULL)<>(OLD.amount IS NULL) OR NEW.amount>OLD.amount
  THEN RAISE EXCEPTION 'immutable execution price'; END IF;
  INSERT INTO credit_channel_reprices(charge_id,attempt,price_snapshot,channel_snapshot,amount,next_amount)
   VALUES(OLD.id,OLD.route_attempt,OLD.price_snapshot,OLD.channel_snapshot,OLD.amount,NEW.amount);
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION credit_execution_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable execution charge'; END IF;
 IF ROW(NEW.business_id,NEW.parent_business_id,NEW.scope_id,NEW.actor_id,NEW.source_member_id,NEW.model_id,NEW.template_revision,NEW.input_hash,NEW.kind,NEW.action,NEW.is_budget,NEW.mode,NEW.pricing_status,NEW.pricing_reason,NEW.price_revision_id,NEW.quote_id,NEW.price_snapshot,NEW.amount)
 IS DISTINCT FROM ROW(OLD.business_id,OLD.parent_business_id,OLD.scope_id,OLD.actor_id,OLD.source_member_id,OLD.model_id,OLD.template_revision,OLD.input_hash,OLD.kind,OLD.action,OLD.is_budget,OLD.mode,OLD.pricing_status,OLD.pricing_reason,OLD.price_revision_id,OLD.quote_id,OLD.price_snapshot,OLD.amount)
 THEN RAISE EXCEPTION 'immutable execution price and identity'; END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
DROP TABLE credit_channel_reprices;
