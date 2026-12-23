-- +goose Up
CREATE TABLE teams (
 id uuid PRIMARY KEY,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
 owner_user_id text NOT NULL REFERENCES users(id),
 archived boolean NOT NULL DEFAULT false,
 version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE resource_scopes (
 id text PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('personal','team')),
 user_id text UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 team_id uuid UNIQUE REFERENCES teams(id),
 CHECK ((kind = 'personal' AND user_id IS NOT NULL AND team_id IS NULL AND id = 'personal:' || user_id)
     OR (kind = 'team' AND user_id IS NULL AND team_id IS NOT NULL AND id = 'team:' || team_id::text))
);
INSERT INTO resource_scopes(id,kind,user_id) SELECT 'personal:' || id, 'personal', id FROM users;
CREATE TABLE team_members (
 team_id uuid NOT NULL REFERENCES teams(id),
 user_id text NOT NULL REFERENCES users(id),
 role text NOT NULL CHECK (role IN ('admin','editor','viewer')),
 active boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(team_id,user_id)
);
CREATE INDEX team_members_user ON team_members(user_id,team_id) WHERE active;
CREATE TABLE team_invitations (
 id uuid PRIMARY KEY,
 team_id uuid NOT NULL REFERENCES teams(id),
 user_id text NOT NULL REFERENCES users(id),
 role text NOT NULL CHECK (role IN ('admin','editor','viewer')),
 status text NOT NULL CHECK (status IN ('pending','accepted','revoked','declined')),
 created_by text NOT NULL REFERENCES users(id),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX team_invitations_pending ON team_invitations(team_id,user_id) WHERE status = 'pending';
CREATE INDEX team_invitations_inbox ON team_invitations(user_id,created_at DESC);
CREATE TABLE team_audits (
 id bigserial PRIMARY KEY,
 team_id uuid NOT NULL REFERENCES teams(id),
 actor_id text NOT NULL REFERENCES users(id),
 action text NOT NULL,
 target_id text NOT NULL DEFAULT '',
 team_version bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE team_audits;
DROP TABLE team_invitations;
DROP TABLE team_members;
DROP TABLE resource_scopes;
DROP TABLE teams;
