-- +goose Up
ALTER TABLE video_assets ALTER COLUMN task_id DROP NOT NULL;
CREATE TABLE audio_assets (
 id uuid PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 storage_backend text NOT NULL,
 storage_profile_id uuid REFERENCES storage_profiles(id),
 storage_key text NOT NULL UNIQUE,
 content_type text NOT NULL CHECK(content_type='audio/mpeg'),
 byte_size bigint NOT NULL CHECK(byte_size>0 AND byte_size<=33554432),
 width integer NOT NULL DEFAULT 0 CHECK(width=0),
 height integer NOT NULL DEFAULT 0 CHECK(height=0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE media_upload_requests (
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 request_hash text NOT NULL,
 asset_kind text NOT NULL CHECK(asset_kind IN ('image','video','audio')),
 asset_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,request_id)
);
ALTER TABLE canvas_nodes DROP CONSTRAINT canvas_nodes_type_check;
ALTER TABLE canvas_nodes ADD CONSTRAINT canvas_nodes_type_check CHECK(type IN ('text','image','video','audio','group','storyboard'));
CREATE TABLE canvas_node_audio_assets (
 canvas_id uuid NOT NULL,
 node_id uuid NOT NULL,
 asset_id uuid NOT NULL REFERENCES audio_assets(id),
 PRIMARY KEY(canvas_id,node_id,asset_id),
 FOREIGN KEY(canvas_id,node_id) REFERENCES canvas_nodes(canvas_id,id) ON DELETE CASCADE
);
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM audio_assets) OR EXISTS (SELECT 1 FROM video_assets WHERE task_id IS NULL) OR EXISTS (SELECT 1 FROM media_upload_requests) OR EXISTS (SELECT 1 FROM canvas_nodes WHERE type='audio') THEN
  RAISE EXCEPTION 'remove uploaded media and audio nodes before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE canvas_node_audio_assets;
ALTER TABLE canvas_nodes DROP CONSTRAINT canvas_nodes_type_check;
ALTER TABLE canvas_nodes ADD CONSTRAINT canvas_nodes_type_check CHECK(type IN ('text','image','video','group','storyboard'));
DROP TABLE media_upload_requests;
DROP TABLE audio_assets;
ALTER TABLE video_assets ALTER COLUMN task_id SET NOT NULL;
