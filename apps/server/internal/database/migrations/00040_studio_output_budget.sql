-- +goose Up
-- Scene code uses a dedicated budget; preserve ordinary Agent settings and any
-- explicit scene value. Bump the version so an already-open admin form conflicts.
UPDATE platform_settings
SET value = jsonb_set(value, '{task}', COALESCE(value->'task', '{}'::jsonb)
    || jsonb_build_object('studioOutputTokens', 32768)),
    version = version + 1, updated_at = now()
WHERE key = 'runtime_policy'
  AND NOT (COALESCE(value->'task', '{}'::jsonb) ? 'studioOutputTokens');

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agent_runs r JOIN agent_sessions s ON s.id=r.session_id
    WHERE s.studio_project_id IS NOT NULL
      AND r.status IN ('queued','running','waiting_input','waiting_approval','waiting_external')) THEN
    RAISE EXCEPTION 'Stop 3D-BOX Agent runs before rolling back';
  END IF;
END $$;
-- +goose StatementEnd
UPDATE platform_settings
SET value=jsonb_set(value, '{task}', (value->'task')-'studioOutputTokens'),
    version=version+1, updated_at=now()
WHERE key='runtime_policy' AND (value->'task') ? 'studioOutputTokens';
