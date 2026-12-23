-- +goose Up
ALTER TABLE agent_sessions ADD COLUMN canvas_id uuid;
ALTER TABLE agent_sessions ADD COLUMN scope_conflict boolean NOT NULL DEFAULT false;

-- A session's last media_options is mutable; inspect every historical turn.
-- Empty scope counts as standalone, so mixed standalone/canvas histories are quarantined too.
WITH scopes AS (
 SELECT session_id,
   count(DISTINCT coalesce(nullif(media_options #>> '{context,canvasId}', ''),
     nullif(media_options #>> '{canvas,canvasId}', ''), '')) AS count,
   min(coalesce(nullif(media_options #>> '{context,canvasId}', ''),
     nullif(media_options #>> '{canvas,canvasId}', ''), '')) AS value
 FROM agent_runs GROUP BY session_id
)
UPDATE agent_sessions s SET
 canvas_id = CASE WHEN scopes.count = 1 AND scopes.value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN scopes.value::uuid END,
 scope_conflict = scopes.count > 1 OR (scopes.value <> '' AND scopes.value !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
FROM scopes WHERE scopes.session_id = s.id
 AND s.director_canvas_id IS NULL AND s.studio_project_id IS NULL;

CREATE INDEX agent_sessions_canvas_history ON agent_sessions(user_id, canvas_id, id)
 WHERE NOT scope_conflict AND director_canvas_id IS NULL AND studio_project_id IS NULL;

-- Preserve the binding even if the canvas is later deleted; never turn it into standalone history.
-- +goose StatementBegin
CREATE FUNCTION agent_session_scope_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.canvas_id IS DISTINCT FROM OLD.canvas_id OR NEW.scope_conflict <> OLD.scope_conflict THEN
  RAISE EXCEPTION 'agent session scope is immutable';
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER agent_session_scope_immutable BEFORE UPDATE ON agent_sessions
 FOR EACH ROW EXECUTE FUNCTION agent_session_scope_immutable();

-- +goose Down
DROP TRIGGER agent_session_scope_immutable ON agent_sessions;
DROP FUNCTION agent_session_scope_immutable();
DROP INDEX agent_sessions_canvas_history;
ALTER TABLE agent_sessions DROP COLUMN scope_conflict;
ALTER TABLE agent_sessions DROP COLUMN canvas_id;
