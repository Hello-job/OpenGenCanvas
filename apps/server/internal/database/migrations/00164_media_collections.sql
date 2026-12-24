-- +goose Up
CREATE TABLE media_collections (
 scope_id text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('image','video','audio')),
 asset_id uuid NOT NULL,
 folder text NOT NULL CHECK (char_length(folder) BETWEEN 1 AND 80),
 tags jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(tags)='array'),
 PRIMARY KEY (scope_id,kind,asset_id,folder)
);
CREATE INDEX media_collection_lookup ON media_collections(scope_id,kind,folder);
-- +goose Down
DROP TABLE media_collections;
