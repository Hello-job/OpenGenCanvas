-- +goose Up
CREATE TABLE google_identities (
    subject text PRIMARY KEY CHECK (length(subject) BETWEEN 1 AND 255),
    user_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    email text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE google_auth_challenges (
    token_hash text PRIMARY KEY,
    nonce_hash text NOT NULL,
    intent text NOT NULL CHECK (intent IN ('login', 'bind')),
    user_id text REFERENCES users(id) ON DELETE CASCADE,
    session_hash text,
    expires_at timestamptz NOT NULL,
    CHECK ((intent = 'login' AND user_id IS NULL AND session_hash IS NULL)
        OR (intent = 'bind' AND user_id IS NOT NULL AND session_hash IS NOT NULL))
);
CREATE INDEX google_auth_challenges_expires_at_idx ON google_auth_challenges(expires_at);

-- +goose Down
DROP TABLE google_auth_challenges;
DROP TABLE google_identities;
