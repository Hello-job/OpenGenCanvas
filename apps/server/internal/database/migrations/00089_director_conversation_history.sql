-- +goose Up
DROP INDEX agent_director_conversation_scope;
CREATE INDEX agent_director_conversation_scope
    ON agent_sessions(user_id, director_canvas_id, director_node_id, updated_at DESC, id)
    WHERE director_canvas_id IS NOT NULL;

-- +goose Down
-- Restoring the unique index fails atomically if a node has multiple conversations.
DROP INDEX agent_director_conversation_scope;
CREATE UNIQUE INDEX agent_director_conversation_scope
    ON agent_sessions(user_id, director_canvas_id, director_node_id)
    WHERE director_canvas_id IS NOT NULL;
