-- +goose Up
CREATE TABLE platform_settings (
 key text PRIMARY KEY,
 value jsonb NOT NULL DEFAULT '{}',
 version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
 updated_by text REFERENCES users(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings(key) VALUES ('runtime_policy'), ('storage');
CREATE TABLE platform_setting_audits (
 id bigserial PRIMARY KEY,
 setting_key text NOT NULL,
 version bigint NOT NULL,
 actor_id text NOT NULL REFERENCES users(id),
 public_value jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(setting_key, version)
);
CREATE TABLE storage_profiles (
 id uuid PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('local','oss','cos')),
 encrypted_config bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE image_assets DROP CONSTRAINT image_assets_storage_backend_check;
ALTER TABLE image_assets ADD CONSTRAINT image_assets_storage_backend_check CHECK(storage_backend IN ('local','oss','cos'));
ALTER TABLE video_assets DROP CONSTRAINT video_assets_storage_backend_check;
ALTER TABLE video_assets ADD CONSTRAINT video_assets_storage_backend_check CHECK(storage_backend IN ('local','oss','cos'));
ALTER TABLE image_assets ADD COLUMN storage_profile_id uuid REFERENCES storage_profiles(id);
ALTER TABLE video_assets ADD COLUMN storage_profile_id uuid REFERENCES storage_profiles(id);
ALTER TABLE image_tasks ADD COLUMN storage_profile_id uuid REFERENCES storage_profiles(id);
CREATE TABLE resource_reservations (
 task_id uuid PRIMARY KEY REFERENCES image_tasks(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 byte_size bigint NOT NULL CHECK(byte_size > 0)
);
CREATE INDEX resource_reservations_owner ON resource_reservations(user_id);
CREATE TABLE resource_upload_usage (
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 day date NOT NULL,
 byte_size bigint NOT NULL CHECK(byte_size >= 0),
 PRIMARY KEY(user_id,day)
);
CREATE TABLE platform_rate_limits (
 key text PRIMARY KEY,
 used integer NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX platform_rate_limits_expiry ON platform_rate_limits(expires_at);
CREATE TABLE provider_circuits (
 connection_id uuid PRIMARY KEY REFERENCES provider_connections(id) ON DELETE CASCADE,
 failures integer NOT NULL DEFAULT 0,
 window_started_at timestamptz NOT NULL DEFAULT now(),
 open_until timestamptz
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM image_assets WHERE storage_backend <> 'local')
  OR EXISTS (SELECT 1 FROM video_assets WHERE storage_backend <> 'local')
  OR EXISTS (SELECT 1 FROM image_tasks WHERE storage_profile_id IS NOT NULL)
  OR EXISTS (SELECT 1 FROM resource_reservations) THEN
  RAISE EXCEPTION 'storage references and resource reservations must be resolved before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE provider_circuits;
DROP TABLE platform_rate_limits;
DROP TABLE resource_upload_usage;
DROP TABLE resource_reservations;
ALTER TABLE image_tasks DROP COLUMN storage_profile_id;
ALTER TABLE video_assets DROP COLUMN storage_profile_id;
ALTER TABLE image_assets DROP COLUMN storage_profile_id;
ALTER TABLE image_assets DROP CONSTRAINT image_assets_storage_backend_check;
ALTER TABLE image_assets ADD CONSTRAINT image_assets_storage_backend_check CHECK(storage_backend='local');
ALTER TABLE video_assets DROP CONSTRAINT video_assets_storage_backend_check;
ALTER TABLE video_assets ADD CONSTRAINT video_assets_storage_backend_check CHECK(storage_backend='local');
DROP TABLE storage_profiles;
DROP TABLE platform_setting_audits;
DROP TABLE platform_settings;
