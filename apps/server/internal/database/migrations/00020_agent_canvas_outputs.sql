-- +goose Up
ALTER TABLE agent_media_requests ADD COLUMN canvas_id uuid REFERENCES canvases(id);
ALTER TABLE agent_media_requests ADD COLUMN canvas_node_id uuid;
ALTER TABLE agent_media_requests ADD CONSTRAINT agent_media_canvas_pair CHECK ((canvas_id IS NULL) = (canvas_node_id IS NULL));
CREATE INDEX agent_media_canvas ON agent_media_requests(user_id, canvas_id, created_at) WHERE canvas_id IS NOT NULL;
-- +goose Down
DROP INDEX agent_media_canvas;
ALTER TABLE agent_media_requests DROP CONSTRAINT agent_media_canvas_pair;
ALTER TABLE agent_media_requests DROP COLUMN canvas_node_id;
ALTER TABLE agent_media_requests DROP COLUMN canvas_id;
