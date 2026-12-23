-- +goose Up
ALTER TABLE provider_connections ADD COLUMN last_tested_at timestamptz;
ALTER TABLE provider_connections ADD COLUMN last_test_version bigint NOT NULL DEFAULT 0;
ALTER TABLE provider_connections ADD COLUMN last_test_ok boolean NOT NULL DEFAULT false;
ALTER TABLE provider_connections ADD COLUMN last_test_error text NOT NULL DEFAULT '';

CREATE TABLE image_tasks (
 id uuid PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 request_hash text NOT NULL,
 node_id uuid NOT NULL,
 model_id uuid NOT NULL REFERENCES published_models(id),
 connection_id uuid NOT NULL REFERENCES provider_connections(id),
 model_name text NOT NULL,
 template_revision text NOT NULL,
 upstream_model text NOT NULL,
 prompt text NOT NULL,
 parameters jsonb NOT NULL,
 input_asset_ids jsonb NOT NULL DEFAULT '[]',
 encrypted_runtime bytea NOT NULL,
 encrypted_result bytea,
 upstream_task_id text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','submitting','processing','saving','succeeded','failed','uncertain')),
 progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
 error_code text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz,
 completed_at timestamptz,
 UNIQUE(user_id, request_id)
);
CREATE INDEX image_tasks_owner_recent ON image_tasks(user_id, created_at DESC);
CREATE INDEX image_tasks_connection_active ON image_tasks(connection_id) WHERE status IN ('submitting','processing','saving');
CREATE TABLE image_assets (
 id uuid PRIMARY KEY,
 task_id uuid NOT NULL UNIQUE REFERENCES image_tasks(id),
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 storage_backend text NOT NULL DEFAULT 'local' CHECK(storage_backend='local'),
 storage_key text NOT NULL UNIQUE,
 content_type text NOT NULL CHECK(content_type IN ('image/png','image/jpeg','image/webp')),
 byte_size bigint NOT NULL CHECK(byte_size>0 AND byte_size<=31457280),
 width integer NOT NULL CHECK(width>0),
 height integer NOT NULL CHECK(height>0),
 created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE image_assets;
DROP TABLE image_tasks;
ALTER TABLE provider_connections DROP COLUMN last_tested_at, DROP COLUMN last_test_version, DROP COLUMN last_test_ok, DROP COLUMN last_test_error;
