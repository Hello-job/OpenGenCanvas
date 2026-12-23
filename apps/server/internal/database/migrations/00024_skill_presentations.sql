-- +goose Up
CREATE TABLE creative_skill_presentations (
 skill_id text PRIMARY KEY,
 description text NOT NULL,
 cover_url text NOT NULL DEFAULT '',
 category text NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'drama', 'film', 'animation', 'ecommerce')),
 featured boolean NOT NULL DEFAULT false,
 version bigint NOT NULL CHECK (version > 0),
 updated_by text NOT NULL REFERENCES users(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE creative_skill_presentations;
