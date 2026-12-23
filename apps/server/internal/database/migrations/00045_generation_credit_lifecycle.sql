-- +goose Up
ALTER TABLE image_tasks ADD COLUMN billing_protocol integer NOT NULL DEFAULT 0 CHECK(billing_protocol IN (0,1));
ALTER TABLE agent_runs ADD COLUMN billing_protocol integer NOT NULL DEFAULT 0 CHECK(billing_protocol IN (0,1));
ALTER TABLE audio_voices ADD COLUMN billing_protocol integer NOT NULL DEFAULT 0 CHECK(billing_protocol IN (0,1));
-- Execution records are shadow accounting facts, distinct from the monetary
-- ledger. Scope/actor/model IDs are historical snapshots, like audit actor IDs;
-- old account/resource cleanup must not erase or rewrite these facts.
CREATE TABLE credit_execution_charges (
 id uuid PRIMARY KEY,
 business_id text NOT NULL UNIQUE,
 parent_business_id text,
 scope_id text NOT NULL,
 actor_id text NOT NULL,
 source_member_id text NOT NULL DEFAULT '',
 model_id text NOT NULL,
 model_name text NOT NULL DEFAULT '',
 template_revision text NOT NULL,
 input_hash text NOT NULL,
 kind text NOT NULL,
 action text NOT NULL,
 is_budget boolean NOT NULL DEFAULT false,
 mode text NOT NULL CHECK(mode IN ('shadow','legacy_exempt')),
 pricing_status text NOT NULL CHECK(pricing_status IN ('quoted','unpriced','unsupported','legacy_exempt')),
 pricing_reason text NOT NULL DEFAULT '',
 price_revision_id uuid REFERENCES model_price_revisions(id),
 quote_id uuid UNIQUE REFERENCES credit_quotes(id),
 price_snapshot jsonb NOT NULL DEFAULT 'null',
 amount bigint CHECK(amount BETWEEN 0 AND 9000000000000000),
 consumed bigint CHECK(consumed BETWEEN 0 AND 9000000000000000),
 state text NOT NULL CHECK(state IN ('reserved','settled','released','uncertain','legacy_exempt')),
 upstream_state text NOT NULL DEFAULT 'not_sent' CHECK(upstream_state IN ('not_sent','sent','succeeded','failed','unknown')),
 reason text NOT NULL DEFAULT '',
 usage jsonb NOT NULL DEFAULT '{}',
 version bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((pricing_status='quoted' AND amount IS NOT NULL AND price_revision_id IS NOT NULL) OR (pricing_status<>'quoted' AND amount IS NULL))
);
CREATE INDEX credit_execution_scope ON credit_execution_charges(scope_id,created_at DESC,id DESC);
CREATE INDEX credit_execution_parent ON credit_execution_charges(parent_business_id);
CREATE INDEX credit_execution_unresolved ON credit_execution_charges(state,created_at) WHERE state IN ('reserved','uncertain');
CREATE TABLE credit_execution_events (
 id bigserial PRIMARY KEY,
 charge_id uuid NOT NULL REFERENCES credit_execution_charges(id),
 event_key text NOT NULL,
 request_hash text NOT NULL DEFAULT '',
 state text NOT NULL,
 upstream_state text NOT NULL,
 reason text NOT NULL,
 actor_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(charge_id,event_key)
);
CREATE UNIQUE INDEX credit_reconcile_request ON credit_execution_events(actor_id,event_key) WHERE event_key LIKE 'reconcile:%';
CREATE TRIGGER credit_execution_events_immutable BEFORE UPDATE OR DELETE ON credit_execution_events FOR EACH ROW EXECUTE FUNCTION credit_immutable();
-- +goose StatementBegin
CREATE FUNCTION credit_execution_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable execution charge'; END IF;
 IF ROW(NEW.business_id,NEW.parent_business_id,NEW.scope_id,NEW.actor_id,NEW.source_member_id,NEW.model_id,NEW.template_revision,NEW.input_hash,NEW.kind,NEW.action,NEW.is_budget,NEW.mode,NEW.pricing_status,NEW.pricing_reason,NEW.price_revision_id,NEW.quote_id,NEW.price_snapshot,NEW.amount)
 IS DISTINCT FROM ROW(OLD.business_id,OLD.parent_business_id,OLD.scope_id,OLD.actor_id,OLD.source_member_id,OLD.model_id,OLD.template_revision,OLD.input_hash,OLD.kind,OLD.action,OLD.is_budget,OLD.mode,OLD.pricing_status,OLD.pricing_reason,OLD.price_revision_id,OLD.quote_id,OLD.price_snapshot,OLD.amount)
 THEN RAISE EXCEPTION 'immutable execution price and identity'; END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER credit_execution_identity_guard BEFORE UPDATE OR DELETE ON credit_execution_charges FOR EACH ROW EXECUTE FUNCTION credit_execution_identity();
INSERT INTO credit_execution_charges(id,business_id,scope_id,actor_id,model_id,model_name,template_revision,input_hash,kind,action,mode,pricing_status,state,created_at)
SELECT md5('media:'||id)::uuid,'media:'||id,scope_id,user_id,model_id,model_name,template_revision,request_hash,kind,'generation','legacy_exempt','legacy_exempt','legacy_exempt',created_at FROM image_tasks;
INSERT INTO credit_execution_charges(id,business_id,scope_id,actor_id,model_id,template_revision,input_hash,kind,action,is_budget,mode,pricing_status,state,created_at)
SELECT md5('run:'||id)::uuid,'run:'||id,'personal:'||user_id,user_id,model_id,model_revision,input_hash,'agent','inference',true,'legacy_exempt','legacy_exempt','legacy_exempt',created_at FROM agent_runs;
INSERT INTO credit_execution_charges(id,business_id,scope_id,actor_id,model_id,template_revision,input_hash,kind,action,mode,pricing_status,state,created_at)
SELECT md5('voice:'||id)::uuid,'voice:'||id,'personal:'||user_id,user_id,COALESCE(model_id::text,''),template_revision,request_hash,'voice','voice_clone','legacy_exempt','legacy_exempt','legacy_exempt',created_at FROM audio_voices WHERE kind='clone' AND user_id IS NOT NULL;

-- +goose Down
DROP TABLE credit_execution_events;
DROP TABLE credit_execution_charges;
DROP FUNCTION credit_execution_identity();
ALTER TABLE audio_voices DROP COLUMN billing_protocol;
ALTER TABLE agent_runs DROP COLUMN billing_protocol;
ALTER TABLE image_tasks DROP COLUMN billing_protocol;
