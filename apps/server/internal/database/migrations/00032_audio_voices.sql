-- +goose Up
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check CHECK(provider IN ('apimart','volcengine','openai-compatible','minimax'));
CREATE TABLE audio_voice_samples (
 user_id text NOT NULL REFERENCES users(id), request_id uuid NOT NULL, request_hash text NOT NULL,
 asset_id uuid NOT NULL UNIQUE REFERENCES audio_assets(id), source text NOT NULL CHECK(source IN ('recorded','uploaded')),
 duration_ms bigint NOT NULL CHECK(duration_ms BETWEEN 10000 AND 300000), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id, request_id)
);
CREATE TABLE audio_voices (
 id uuid PRIMARY KEY, user_id text REFERENCES users(id), connection_id uuid NOT NULL REFERENCES provider_connections(id),
 provider_key text NOT NULL, name text NOT NULL, kind text NOT NULL CHECK(kind IN ('system','clone')),
 status text NOT NULL CHECK(status IN ('queued','uploading','cloning','ready','failed','uncertain')),
 version bigint NOT NULL DEFAULT 1, model_id uuid REFERENCES published_models(id), template_revision text NOT NULL DEFAULT '', consented_at timestamptz, request_id uuid, request_hash text NOT NULL DEFAULT '',
 sample_asset_id uuid REFERENCES audio_assets(id), encrypted_runtime bytea, upstream_file_id bigint,
 error_code text NOT NULL DEFAULT '', first_used_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id, request_id), UNIQUE(connection_id, provider_key),
 CHECK((kind='system' AND user_id IS NULL AND request_id IS NULL AND status='ready') OR
       (kind='clone' AND user_id IS NOT NULL AND request_id IS NOT NULL AND sample_asset_id IS NOT NULL AND encrypted_runtime IS NOT NULL AND model_id IS NOT NULL AND template_revision<>'' AND consented_at IS NOT NULL))
);
CREATE INDEX audio_voices_owner_idx ON audio_voices(user_id, connection_id);
CREATE TABLE audio_voice_favorites (
 user_id text NOT NULL REFERENCES users(id), voice_id uuid NOT NULL REFERENCES audio_voices(id),
 PRIMARY KEY(user_id, voice_id)
);
ALTER TABLE image_tasks ADD COLUMN voice_id uuid REFERENCES audio_voices(id);
ALTER TABLE image_tasks ADD COLUMN voice_preview boolean NOT NULL DEFAULT false;
CREATE INDEX audio_voice_preview_idx ON image_tasks(user_id,voice_id,model_id,created_at DESC) WHERE voice_preview;
-- +goose Down
-- MiniMax connections must be removed before reverting this capability.
ALTER TABLE provider_connections DROP CONSTRAINT provider_connections_provider_check;
ALTER TABLE provider_connections ADD CONSTRAINT provider_connections_provider_check CHECK(provider IN ('apimart','volcengine','openai-compatible'));
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM audio_voices WHERE kind='clone') OR EXISTS(SELECT 1 FROM image_tasks WHERE voice_id IS NOT NULL) THEN
 RAISE EXCEPTION 'voice clones and accepted speech tasks prevent rollback';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE image_tasks DROP COLUMN voice_preview;
ALTER TABLE image_tasks DROP COLUMN voice_id;
DROP TABLE audio_voice_favorites;
DROP TABLE audio_voices;
DROP TABLE audio_voice_samples;
