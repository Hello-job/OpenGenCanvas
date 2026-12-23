-- +goose Up
CREATE TABLE canvas_node_video_assets (
 canvas_id uuid NOT NULL,
 node_id uuid NOT NULL,
 asset_id uuid NOT NULL REFERENCES video_assets(id),
 PRIMARY KEY(canvas_id,node_id,asset_id),
 FOREIGN KEY(canvas_id,node_id) REFERENCES canvas_nodes(canvas_id,id) ON DELETE CASCADE
);

-- +goose Down
-- Fail rather than discard persisted video references.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM canvas_node_video_assets) THEN
  RAISE EXCEPTION 'canvas video references must be removed before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE canvas_node_video_assets;
