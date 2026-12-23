-- +goose Up
ALTER TABLE agent_sessions ADD COLUMN director_canvas_id uuid;
ALTER TABLE agent_sessions ADD COLUMN director_node_id uuid;
ALTER TABLE agent_sessions ADD CONSTRAINT director_session_scope CHECK ((director_canvas_id IS NULL) = (director_node_id IS NULL));
CREATE UNIQUE INDEX agent_director_conversation_scope ON agent_sessions(user_id,director_canvas_id,director_node_id) WHERE director_canvas_id IS NOT NULL;

-- +goose Down
DROP INDEX agent_director_conversation_scope;
ALTER TABLE agent_sessions DROP CONSTRAINT director_session_scope;
ALTER TABLE agent_sessions DROP COLUMN director_node_id;
ALTER TABLE agent_sessions DROP COLUMN director_canvas_id;
