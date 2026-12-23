-- +goose Up
CREATE TABLE image_style_library (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  style_id text NOT NULL,
  favorite boolean NOT NULL DEFAULT false,
  last_used_at timestamptz,
  PRIMARY KEY (user_id, style_id)
);

-- +goose Down
DROP TABLE image_style_library;
