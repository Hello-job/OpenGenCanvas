-- +goose Up
CREATE TABLE commerce_orders (
 id uuid PRIMARY KEY,
 request_id uuid NOT NULL,
 actor_id text NOT NULL REFERENCES users(id),
 scope_id text NOT NULL REFERENCES resource_scopes(id),
 version bigint NOT NULL REFERENCES commerce_settings(version),
 channel text NOT NULL CHECK(channel IN ('wechat','alipay')),
 started_at timestamptz,
 qr bytea,
 product_id uuid NOT NULL,
 name text NOT NULL,
 amount_fen bigint NOT NULL CHECK(amount_fen > 0),
 credits_minor bigint NOT NULL CHECK(credits_minor > 0),
 status text NOT NULL CHECK(status IN ('pending','paid','refunding','refunded','closed')),
 trade text,
 operation_id uuid UNIQUE REFERENCES credit_operations(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz,
 refunded_at timestamptz,
 checked_at timestamptz,
 UNIQUE(actor_id,request_id),
 CHECK ((status IN ('paid','refunding','refunded')) = (operation_id IS NOT NULL AND trade IS NOT NULL AND paid_at IS NOT NULL)),
 CHECK ((status='refunded') = (refunded_at IS NOT NULL))
);
CREATE UNIQUE INDEX commerce_trade ON commerce_orders(channel,trade) WHERE trade IS NOT NULL;
CREATE INDEX commerce_orders_queue ON commerce_orders(checked_at NULLS FIRST) WHERE status IN ('pending','refunding');
CREATE INDEX commerce_actor ON commerce_orders(actor_id,scope_id,created_at DESC);
CREATE INDEX commerce_paid ON commerce_orders(paid_at);
CREATE INDEX commerce_refunded ON commerce_orders(refunded_at);

CREATE TABLE commerce_refunds (
 id uuid PRIMARY KEY,
 order_id uuid NOT NULL REFERENCES commerce_orders(id),
 actor_id text NOT NULL REFERENCES users(id),
 reason text NOT NULL,
 hold_id uuid NOT NULL UNIQUE REFERENCES credit_operations(id),
 operation_id uuid UNIQUE REFERENCES credit_operations(id),
 status text NOT NULL CHECK(status IN ('pending','succeeded','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((status='pending')=(operation_id IS NULL))
);
CREATE UNIQUE INDEX commerce_one_refund ON commerce_refunds(order_id) WHERE status <> 'failed';

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM commerce_orders) THEN RAISE EXCEPTION 'Preserve orders before downgrading'; END IF;
END $$;
-- +goose StatementEnd
DROP TABLE commerce_refunds, commerce_orders;
