-- +goose Up
ALTER TABLE canvas_nodes DROP CONSTRAINT canvas_nodes_type_check;
ALTER TABLE canvas_nodes ADD CONSTRAINT canvas_nodes_type_check CHECK (type IN ('text','image','video','group','storyboard'));

-- +goose Down
-- Existing grouped documents must be explicitly dissolved before downgrading; never discard them.
ALTER TABLE canvas_nodes DROP CONSTRAINT canvas_nodes_type_check;
ALTER TABLE canvas_nodes ADD CONSTRAINT canvas_nodes_type_check CHECK (type IN ('text','image','video'));
