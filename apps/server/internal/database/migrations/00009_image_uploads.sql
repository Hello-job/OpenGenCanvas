-- +goose Up
ALTER TABLE image_assets ALTER COLUMN task_id DROP NOT NULL;
CREATE TABLE image_upload_requests (
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 request_hash text NOT NULL,
 asset_id uuid NOT NULL REFERENCES image_assets(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id, request_id)
);

-- +goose Down
-- Refuse destructive rollback while independently uploaded assets are in use.
ALTER TABLE image_assets ALTER COLUMN task_id SET NOT NULL;
DROP TABLE image_upload_requests;
