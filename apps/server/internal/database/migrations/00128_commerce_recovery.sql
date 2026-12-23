-- +goose Up
-- Preserve verified money movements even when the wallet cannot accept more credit.
ALTER TABLE commerce_orders DROP CONSTRAINT commerce_orders_status_check,
 DROP CONSTRAINT commerce_orders_check,
 ADD COLUMN expires_at timestamptz,
 ADD COLUMN check_failed boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT commerce_payment_state CHECK (
  (status IN ('pending','closed') AND trade IS NULL AND paid_at IS NULL AND operation_id IS NULL) OR
  (trade IS NOT NULL AND paid_at IS NOT NULL AND (
    (status='received' AND operation_id IS NULL) OR (status='paid' AND operation_id IS NOT NULL)
    OR status IN ('refunding','refunded')
  ))
 );
UPDATE commerce_orders SET expires_at=coalesce(started_at,created_at)+interval '30 minutes';
ALTER TABLE commerce_orders ALTER COLUMN expires_at SET NOT NULL;
ALTER TABLE commerce_refunds ALTER COLUMN hold_id DROP NOT NULL,
 DROP CONSTRAINT commerce_refunds_check,
 ADD COLUMN sent_at timestamptz,
 ADD CONSTRAINT commerce_refund_state CHECK (
   (operation_id IS NOT NULL) = (hold_id IS NOT NULL AND status<>'pending')
 );
-- A legacy pending request may already have reached the merchant. Only query it.
UPDATE commerce_refunds SET sent_at=created_at;
DROP INDEX commerce_orders_queue;
CREATE INDEX commerce_orders_queue ON commerce_orders(checked_at NULLS FIRST)
 WHERE status IN ('pending','received','refunding');
CREATE INDEX commerce_product_orders ON commerce_orders(product_id,actor_id,created_at)
 WHERE status <> 'closed';
CREATE INDEX commerce_code_batches ON commerce_codes(batch_id,created_at DESC);
CREATE TABLE commerce_events (
 id uuid PRIMARY KEY,
 order_id uuid NOT NULL REFERENCES commerce_orders(id),
 actor_id text,
 kind text NOT NULL,
 note text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commerce_order_events ON commerce_events(order_id,created_at DESC);
CREATE TRIGGER commerce_events_immutable BEFORE UPDATE OR DELETE ON commerce_events
 FOR EACH ROW EXECUTE FUNCTION credit_immutable();
ALTER TABLE commerce_reports ADD COLUMN repairs jsonb NOT NULL DEFAULT '[]';

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM commerce_orders) OR EXISTS (SELECT FROM commerce_reports) THEN
   RAISE EXCEPTION 'Preserve payment and reconciliation history before downgrading';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE commerce_reports DROP COLUMN repairs;
DROP TABLE commerce_events;
DROP INDEX commerce_code_batches,commerce_product_orders,commerce_orders_queue;
CREATE INDEX commerce_orders_queue ON commerce_orders(checked_at NULLS FIRST) WHERE status IN ('pending','refunding');
ALTER TABLE commerce_refunds DROP CONSTRAINT commerce_refund_state, DROP COLUMN sent_at,
 ALTER COLUMN hold_id SET NOT NULL, ADD CHECK ((status='pending')=(operation_id IS NULL));
ALTER TABLE commerce_orders DROP CONSTRAINT commerce_payment_state, DROP COLUMN expires_at,DROP COLUMN check_failed,
 ADD CONSTRAINT commerce_orders_status_check CHECK(status IN ('pending','paid','refunding','refunded','closed')),
 ADD CONSTRAINT commerce_orders_check CHECK (
   (status IN ('paid','refunding','refunded'))=(operation_id IS NOT NULL AND trade IS NOT NULL AND paid_at IS NOT NULL)
 );
