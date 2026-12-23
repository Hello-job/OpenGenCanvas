-- +goose Up
ALTER TABLE feishu_connections ADD COLUMN application text NOT NULL DEFAULT '';
CREATE TABLE feishu_setup_requests (
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 session_hash text NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 connection_version bigint NOT NULL,
 step text NOT NULL CHECK (step IN ('application','authorization')),
 state text NOT NULL CHECK (state IN ('starting','pending','polling','complete','failed')),
 payload text NOT NULL DEFAULT '',
 verification_url text NOT NULL DEFAULT '',
 error_code text NOT NULL DEFAULT '',
 interval_seconds integer NOT NULL DEFAULT 5 CHECK (interval_seconds BETWEEN 5 AND 60),
 expires_at timestamptz NOT NULL,
 next_poll_at timestamptz NOT NULL,
 lease_until timestamptz NOT NULL,
 nonce text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (user_id,request_id)
);
CREATE INDEX feishu_setup_session ON feishu_setup_requests(user_id,session_hash,created_at DESC);
CREATE INDEX feishu_setup_expiry ON feishu_setup_requests(expires_at);
-- +goose Down
DROP TABLE feishu_setup_requests;
ALTER TABLE feishu_connections DROP COLUMN application;
