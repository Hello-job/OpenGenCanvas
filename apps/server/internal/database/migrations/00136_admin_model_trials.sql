-- +goose Up
CREATE TABLE admin_model_trials (
 id uuid PRIMARY KEY,
 actor_id text NOT NULL REFERENCES users(id),
 request_id uuid NOT NULL,
 input_hash text NOT NULL,
 model_id text NOT NULL,
 model_version bigint NOT NULL,
 connection_id text NOT NULL,
 connection_version bigint NOT NULL,
 kind text NOT NULL CHECK (kind IN ('chat','image','video','audio')),
 upstream_model text NOT NULL,
 authorized bigint NOT NULL CHECK (authorized BETWEEN 0 AND 9000000000000000),
 business_id text NOT NULL UNIQUE,
 task_id uuid,
 status text NOT NULL CHECK (status IN ('queued','submitting','succeeded','failed','uncertain','media')),
 encrypted_input bytea,
 encrypted_output bytea,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(actor_id,request_id)
);
CREATE INDEX admin_model_trial_history ON admin_model_trials(actor_id,model_id,created_at DESC);
CREATE INDEX admin_model_trial_busy ON admin_model_trials(connection_id) WHERE status='submitting';

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM admin_model_trials) THEN
  RAISE EXCEPTION 'Preserve authorized trial history before downgrading';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE admin_model_trials;
