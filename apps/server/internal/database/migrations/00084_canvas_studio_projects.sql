-- +goose Up
ALTER TABLE canvases
  ADD COLUMN studio_kind text NOT NULL DEFAULT '' CHECK (studio_kind IN ('', 'drama', 'marketing', 'commerce-drama')),
  ADD COLUMN studio_brief_node_id uuid,
  ADD COLUMN studio_input_hash text NOT NULL DEFAULT '';
CREATE INDEX canvases_studio_recent ON canvases(scope_id, studio_kind, updated_at DESC) WHERE studio_kind <> '';

-- +goose Down
DROP INDEX canvases_studio_recent;
ALTER TABLE canvases DROP COLUMN studio_input_hash, DROP COLUMN studio_brief_node_id, DROP COLUMN studio_kind;
