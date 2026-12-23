-- +goose Up
ALTER TABLE credit_operations DROP CONSTRAINT credit_operations_kind_check;
ALTER TABLE credit_operations ADD CHECK (kind IN ('adjust','allocate','reclaim','reserve','settle','release','uncertain','refund','member_removed','test_recharge'));
CREATE TABLE credit_recharge_orders (
 id uuid PRIMARY KEY,
 request_id uuid NOT NULL,
 actor_id text NOT NULL REFERENCES users(id),
 scope_id text NOT NULL REFERENCES resource_scopes(id),
 payment_mode text NOT NULL CHECK(payment_mode = 'test'),
 amount_fen bigint NOT NULL CHECK(amount_fen > 0),
 credits_minor bigint NOT NULL CHECK(credits_minor > 0),
 status text NOT NULL CHECK(status IN ('pending','paid')),
 operation_id uuid UNIQUE REFERENCES credit_operations(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(actor_id,request_id),
 CHECK((status = 'paid') = (operation_id IS NOT NULL))
);

-- +goose Down
-- The original ledger constraint prevents rollback once a recharge was paid.
ALTER TABLE credit_operations DROP CONSTRAINT credit_operations_kind_check;
ALTER TABLE credit_operations ADD CHECK (kind IN ('adjust','allocate','reclaim','reserve','settle','release','uncertain','refund','member_removed'));
DROP TABLE credit_recharge_orders;
