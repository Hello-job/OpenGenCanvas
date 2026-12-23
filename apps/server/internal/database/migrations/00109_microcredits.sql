-- +goose Up
-- Run with writers stopped. Only credit-denominated fields change units.
-- A range violation aborts the whole transaction. Keep this pure converter for
-- encrypted legacy Agent memory snapshots, which are opened only by their owner.
-- +goose StatementBegin
CREATE FUNCTION credit_migrate_milli(v jsonb, kind text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE k text; entry jsonb; result jsonb := v; child text; n numeric;
BEGIN
 IF jsonb_typeof(v)='array' THEN
   SELECT coalesce(jsonb_agg(credit_migrate_milli(x,kind) ORDER BY i),'[]'::jsonb)
   INTO result FROM jsonb_array_elements(v) WITH ORDINALITY AS a(x,i);
   RETURN result;
 END IF;
 IF jsonb_typeof(v)<>'object' THEN RETURN v; END IF;
 IF kind='snapshot' THEN result:=result||'{"legacyMilli":true}'::jsonb; END IF;
 FOR k,entry IN SELECT * FROM jsonb_each(v) LOOP
   IF entry='null' OR entry='""' THEN CONTINUE; END IF;
   child:=CASE
     WHEN kind='snapshot' AND k='price' THEN 'price'
     WHEN kind='snapshot' AND k='channel' THEN 'channel'
     WHEN kind='channel' AND k='cost' THEN 'price'
     WHEN kind='price' AND k='rules' THEN 'rule'
     WHEN kind IN ('snapshot','rule') AND k='tokens' THEN 'tokens'
     WHEN kind='rule' AND k IN ('estimate','items') THEN k
   END;
   IF child IS NOT NULL THEN
     result:=jsonb_set(result,ARRAY[k],credit_migrate_milli(entry,child));
   ELSIF (kind='snapshot' AND k IN ('additionalSale','billMinorPerUsd'))
      OR (kind='rule' AND k IN ('rate','reserve','referenceImageRate','gatewayFixedRate','billMinorPerUsd'))
      OR (kind='tokens' AND k IN ('input','output','cachedInput'))
      OR (kind='items' AND k='saleRate') OR (kind='estimate' AND k='rate') THEN
     n:=trim_scale((entry #>> '{}')::numeric * 1000);
     IF n<0 OR n>9000000000000000 THEN RAISE EXCEPTION 'credit conversion out of range: %',k; END IF;
     result:=jsonb_set(result,ARRAY[k],CASE WHEN jsonb_typeof(entry)='string' THEN to_jsonb(n::text) ELSE to_jsonb(n) END);
   END IF;
 END LOOP;
 RETURN result;
END $$;
-- +goose StatementEnd
LOCK TABLE credit_accounts,credit_scopes,credit_entries,credit_quotes,credit_reservations,
 credit_execution_charges,model_price_revisions,credit_recharge_orders IN ACCESS EXCLUSIVE MODE;
-- Check the aggregate wallet limit as well as individual columns. Never clip balances.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT scope_id FROM credit_accounts GROUP BY scope_id
            HAVING sum(available::numeric+reserved)>9000000000000) THEN
   RAISE EXCEPTION 'Wallet exceeds microcredit capacity. Stop and reconcile before migration.';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE credit_entries DISABLE TRIGGER credit_entries_immutable;
ALTER TABLE credit_quotes DISABLE TRIGGER credit_quotes_immutable;
ALTER TABLE model_price_revisions DISABLE TRIGGER model_prices_immutable;
ALTER TABLE credit_execution_charges DISABLE TRIGGER credit_execution_identity_guard;
ALTER TABLE credit_execution_charges DISABLE TRIGGER credit_run_limit_immutable;
UPDATE credit_accounts SET available=available*1000,reserved=reserved*1000;
UPDATE credit_scopes SET version=version+1;
UPDATE credit_entries SET available_delta=available_delta*1000,reserved_delta=reserved_delta*1000;
UPDATE credit_recharge_orders SET credits_minor=credits_minor*1000;
UPDATE credit_reservations SET amount=amount*1000,consumed=consumed*1000,refunded=refunded*1000;
UPDATE credit_quotes SET amount=amount*1000,expires_at=least(expires_at,now());
DELETE FROM credit_confirmations;
UPDATE model_price_revisions SET rules=credit_migrate_milli(rules,'rule');
UPDATE credit_execution_charges SET amount=amount*1000,consumed=consumed*1000,run_limit=run_limit*1000,
 price_snapshot=credit_migrate_milli(price_snapshot,'snapshot'),
 channel_snapshot=credit_migrate_milli(channel_snapshot,'channel');
ALTER TABLE credit_execution_charges ENABLE TRIGGER credit_run_limit_immutable;
ALTER TABLE credit_execution_charges ENABLE TRIGGER credit_execution_identity_guard;
ALTER TABLE model_price_revisions ENABLE TRIGGER model_prices_immutable;
ALTER TABLE credit_quotes ENABLE TRIGGER credit_quotes_immutable;
ALTER TABLE credit_entries ENABLE TRIGGER credit_entries_immutable;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Microcredit transactions cannot be truncated. Restore the coordinated pre-upgrade backup.'; END $$;
-- +goose StatementEnd
