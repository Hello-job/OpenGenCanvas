-- +goose Up
ALTER TABLE image_assets DROP CONSTRAINT image_assets_content_type_check;
ALTER TABLE image_assets ADD CONSTRAINT image_assets_content_type_check
  CHECK (content_type IN ('image/png','image/jpeg','image/webp','image/gif','image/svg+xml'));

CREATE TABLE canvas_image_batches (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  input_hash text NOT NULL,
  PRIMARY KEY (user_id, request_id)
);

-- +goose Down
DROP TABLE canvas_image_batches;
ALTER TABLE image_assets DROP CONSTRAINT image_assets_content_type_check;
ALTER TABLE image_assets ADD CONSTRAINT image_assets_content_type_check
  CHECK (content_type IN ('image/png','image/jpeg','image/webp'));
