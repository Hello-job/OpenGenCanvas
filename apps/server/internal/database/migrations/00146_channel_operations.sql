-- +goose Up
ALTER TABLE published_models ADD COLUMN tags jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK (jsonb_typeof(tags)='array' AND jsonb_array_length(tags)<=8);
CREATE INDEX model_route_attempts_channel_recent
 ON model_route_attempts (channel_model_id,created_at DESC,business_id,attempt);
CREATE INDEX model_route_attempts_upstream_lookup
 ON model_route_attempts (upstream_request_id) WHERE upstream_request_id<>'';
CREATE TABLE admin_call_asset_access (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id text NOT NULL,
 business_id text NOT NULL,
 attempt integer NOT NULL CHECK (attempt>0),
 asset_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM admin_call_asset_access) OR EXISTS (SELECT FROM published_models WHERE tags<>'[]') THEN
  RAISE EXCEPTION 'Preserve saved model tags and administrative media access history';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE admin_call_asset_access;
DROP INDEX model_route_attempts_upstream_lookup;
DROP INDEX model_route_attempts_channel_recent;
ALTER TABLE published_models DROP COLUMN tags;
