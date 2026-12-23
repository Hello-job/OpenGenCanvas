-- +goose Up
ALTER TABLE credit_operations DROP CONSTRAINT credit_operations_kind_check;
ALTER TABLE credit_operations ADD CHECK (kind IN ('adjust','allocate','reclaim','reserve','settle','release','uncertain','refund','member_removed','test_recharge','recharge','recharge_hold','recharge_refund','recharge_release','redeem','signup','checkin'));

CREATE TABLE commerce_settings (
 version bigint PRIMARY KEY,
 actor_id text NOT NULL REFERENCES users(id),
 policy jsonb NOT NULL,
 sealed bytea,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE commerce_codes (
 id uuid PRIMARY KEY,
 batch_id uuid NOT NULL,
 actor_id text NOT NULL REFERENCES users(id),
 hash text NOT NULL UNIQUE,
 suffix text NOT NULL,
 credits_minor bigint NOT NULL CHECK (credits_minor BETWEEN 1 AND 9000000000000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 disabled_by text REFERENCES users(id),
 operation_id uuid UNIQUE REFERENCES credit_operations(id),
 CHECK (operation_id IS NULL OR disabled_by IS NULL)
);
CREATE INDEX commerce_codes_created ON commerce_codes(created_at DESC,id);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM commerce_codes) OR EXISTS (SELECT FROM commerce_settings) THEN
   RAISE EXCEPTION 'Preserve payment history before downgrading';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE credit_operations DROP CONSTRAINT credit_operations_kind_check;
ALTER TABLE credit_operations ADD CHECK (kind IN ('adjust','allocate','reclaim','reserve','settle','release','uncertain','refund','member_removed','test_recharge'));
DROP TABLE commerce_codes, commerce_settings;
