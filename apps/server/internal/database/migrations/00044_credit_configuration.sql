-- +goose Up
-- Integer minor units; one displayed credit is 1000 minor units. All balances
-- start at zero. This migration does not enable generation billing.
CREATE TABLE credit_scopes (
 scope_id text PRIMARY KEY REFERENCES resource_scopes(id),
 version bigint NOT NULL DEFAULT 1 CHECK(version > 0)
);
CREATE TABLE credit_accounts (
 id text PRIMARY KEY,
 scope_id text NOT NULL REFERENCES credit_scopes(scope_id),
 member_id text NOT NULL DEFAULT '',
 available bigint NOT NULL DEFAULT 0 CHECK(available BETWEEN 0 AND 9000000000000000),
 reserved bigint NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND 9000000000000000),
 UNIQUE(scope_id,member_id),
 CHECK(id=scope_id || '|' || member_id)
);
CREATE TABLE credit_operations (
 id uuid PRIMARY KEY,
 scope_id text NOT NULL REFERENCES credit_scopes(scope_id),
 actor_id text NOT NULL,
 request_id text NOT NULL,
 request_hash text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('adjust','allocate','reclaim','reserve','settle','release','uncertain','refund','member_removed')),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 1 AND 200),
 version bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(actor_id,request_id)
);
CREATE INDEX credit_operations_scope ON credit_operations(scope_id,created_at DESC,id DESC);
CREATE TABLE credit_entries (
 id bigserial PRIMARY KEY,
 operation_id uuid NOT NULL REFERENCES credit_operations(id),
 account_id text NOT NULL REFERENCES credit_accounts(id),
 available_delta bigint NOT NULL,
 reserved_delta bigint NOT NULL,
 CHECK(available_delta<>0 OR reserved_delta<>0)
);
CREATE INDEX credit_entries_account ON credit_entries(account_id,id);
CREATE TABLE model_price_books (
 model_id uuid PRIMARY KEY REFERENCES published_models(id),
 version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
 revision_id uuid
);
CREATE TABLE model_price_revisions (
 id uuid PRIMARY KEY,
 model_id uuid NOT NULL REFERENCES model_price_books(model_id),
 version bigint NOT NULL CHECK(version>0),
 template_revision text NOT NULL,
 rules jsonb NOT NULL CHECK(jsonb_typeof(rules)='array'),
 created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(model_id,version),
 UNIQUE(model_id,id)
);
ALTER TABLE model_price_books ADD CONSTRAINT price_book_revision FOREIGN KEY(model_id,revision_id) REFERENCES model_price_revisions(model_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE credit_quotes (
 id uuid PRIMARY KEY,
 scope_id text NOT NULL REFERENCES resource_scopes(id),
 actor_id text NOT NULL,
 model_id uuid NOT NULL REFERENCES published_models(id),
 template_revision text NOT NULL,
 price_revision_id uuid NOT NULL REFERENCES model_price_revisions(id),
 input_hash text NOT NULL,
 amount bigint NOT NULL CHECK(amount BETWEEN 0 AND 9000000000000000),
 unit text NOT NULL,
 quantity bigint NOT NULL CHECK(quantity>0),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX credit_quotes_expiry ON credit_quotes(expires_at);
CREATE TABLE credit_reservations (
 id uuid PRIMARY KEY,
 business_id text NOT NULL UNIQUE,
 quote_id uuid NOT NULL UNIQUE REFERENCES credit_quotes(id),
 scope_id text NOT NULL REFERENCES credit_scopes(scope_id),
 actor_id text NOT NULL,
 account_id text NOT NULL REFERENCES credit_accounts(id),
 amount bigint NOT NULL CHECK(amount BETWEEN 0 AND 9000000000000000),
 consumed bigint NOT NULL DEFAULT 0 CHECK(consumed>=0 AND consumed<=amount),
 refunded bigint NOT NULL DEFAULT 0 CHECK(refunded>=0 AND refunded<=consumed),
 state text NOT NULL CHECK(state IN ('reserved','uncertain','settled','released')),
 created_at timestamptz NOT NULL DEFAULT now()
);
-- Audit facts and price/quote snapshots are append-only even for application SQL.
-- +goose StatementBegin
CREATE FUNCTION credit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'immutable credit record';
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER credit_operations_immutable BEFORE UPDATE OR DELETE ON credit_operations FOR EACH ROW EXECUTE FUNCTION credit_immutable();
CREATE TRIGGER credit_entries_immutable BEFORE UPDATE OR DELETE ON credit_entries FOR EACH ROW EXECUTE FUNCTION credit_immutable();
CREATE TRIGGER model_prices_immutable BEFORE UPDATE OR DELETE ON model_price_revisions FOR EACH ROW EXECUTE FUNCTION credit_immutable();
CREATE TRIGGER credit_quotes_immutable BEFORE UPDATE OR DELETE ON credit_quotes FOR EACH ROW EXECUTE FUNCTION credit_immutable();

-- +goose Down
DROP TABLE credit_reservations;
DROP TABLE credit_quotes;
ALTER TABLE model_price_books DROP CONSTRAINT price_book_revision;
DROP TABLE model_price_revisions;
DROP TABLE model_price_books;
DROP TABLE credit_entries;
DROP TABLE credit_operations;
DROP TABLE credit_accounts;
DROP TABLE credit_scopes;
DROP FUNCTION credit_immutable();
