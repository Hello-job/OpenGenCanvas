-- +goose Up
-- Short-lived authorizations cover an entire submission, including heterogeneous batches.
-- No prompt, credential or provider configuration is stored here.
CREATE TABLE credit_confirmations (
    id uuid PRIMARY KEY,
    actor_id text NOT NULL,
    fingerprint text NOT NULL,
    amount bigint NOT NULL CHECK (amount >= 0),
    expires_at timestamptz NOT NULL
);
CREATE INDEX credit_confirmations_expiry ON credit_confirmations(expires_at);

-- +goose Down
DROP TABLE credit_confirmations;
