-- +goose Up
CREATE TABLE agent_oauth_clients (
    id text PRIMARY KEY,
    name text NOT NULL,
    redirect_uris jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE agent_oauth_requests (
    id text PRIMARY KEY,
    client_id text NOT NULL REFERENCES agent_oauth_clients(id) ON DELETE CASCADE,
    redirect_uri text NOT NULL,
    state text NOT NULL,
    challenge text NOT NULL,
    scope text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE TABLE agent_oauth_grants (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id text NOT NULL REFERENCES agent_oauth_clients(id) ON DELETE CASCADE,
    canvas_id uuid REFERENCES canvases(id) ON DELETE CASCADE,
    scope text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);
CREATE INDEX agent_oauth_grants_user_idx ON agent_oauth_grants(user_id, created_at);
CREATE TABLE agent_oauth_codes (
    hash text PRIMARY KEY,
    grant_id text NOT NULL REFERENCES agent_oauth_grants(id) ON DELETE CASCADE,
    redirect_uri text NOT NULL,
    challenge text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE TABLE agent_oauth_tokens (
    hash text PRIMARY KEY,
    grant_id text NOT NULL REFERENCES agent_oauth_grants(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('access', 'refresh')),
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);
CREATE INDEX agent_oauth_tokens_grant_idx ON agent_oauth_tokens(grant_id);
CREATE TABLE agent_external_sessions (
    session_id uuid PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE,
    grant_id text NOT NULL REFERENCES agent_oauth_grants(id) ON DELETE CASCADE
);
CREATE INDEX agent_external_sessions_grant_idx ON agent_external_sessions(grant_id);

-- +goose Down
DROP TABLE agent_external_sessions;
DROP TABLE agent_oauth_tokens;
DROP TABLE agent_oauth_codes;
DROP TABLE agent_oauth_grants;
DROP TABLE agent_oauth_requests;
DROP TABLE agent_oauth_clients;
