-- +goose Up
ALTER TABLE canvas_nodes DROP CONSTRAINT canvas_nodes_type_check;
ALTER TABLE canvas_nodes ADD CONSTRAINT canvas_nodes_type_check CHECK(type IN ('text','image','video','audio','group','storyboard','director','script'));

-- +goose Down
ALTER TABLE canvas_nodes DROP CONSTRAINT canvas_nodes_type_check;
ALTER TABLE canvas_nodes ADD CONSTRAINT canvas_nodes_type_check CHECK(type IN ('text','image','video','audio','group','storyboard','director'));
