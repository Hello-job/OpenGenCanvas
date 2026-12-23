-- +goose Up
-- Linked projects are immutable asset buckets, never a second writable scene.
ALTER TABLE studio_projects ADD COLUMN director_canvas_id uuid;
ALTER TABLE studio_projects ADD COLUMN director_node_id uuid;
ALTER TABLE studio_projects ADD CONSTRAINT studio_director_scope CHECK ((director_canvas_id IS NULL) = (director_node_id IS NULL));
CREATE UNIQUE INDEX studio_director_assets ON studio_projects(user_id,director_canvas_id,director_node_id) WHERE director_canvas_id IS NOT NULL;
CREATE TABLE director_model_sources (
  asset_id uuid PRIMARY KEY REFERENCES studio_assets(id),
  user_id text NOT NULL REFERENCES users(id),
  run_id uuid NOT NULL REFERENCES agent_runs(id),
  source_hash text NOT NULL,
  source text NOT NULL CHECK (octet_length(source) BETWEEN 1 AND 60000),
  UNIQUE(run_id,source_hash)
);
CREATE TABLE canvas_node_model_assets (
  canvas_id uuid NOT NULL,
  node_id uuid NOT NULL,
  asset_id uuid NOT NULL REFERENCES studio_assets(id),
  PRIMARY KEY(canvas_id,node_id,asset_id),
  FOREIGN KEY(canvas_id,node_id) REFERENCES canvas_nodes(canvas_id,id) ON DELETE CASCADE
);

-- +goose Down
DROP TABLE canvas_node_model_assets;
DROP TABLE director_model_sources;
DROP INDEX studio_director_assets;
ALTER TABLE studio_projects DROP CONSTRAINT studio_director_scope;
ALTER TABLE studio_projects DROP COLUMN director_node_id;
ALTER TABLE studio_projects DROP COLUMN director_canvas_id;
