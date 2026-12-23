-- +goose Up
ALTER TABLE channel_cost_revisions ADD COLUMN inherited boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT inherited_cost_empty CHECK (NOT inherited OR tiers='[]'::jsonb);

CREATE TABLE channel_archive_batches (
 id uuid PRIMARY KEY,
 actor_id text NOT NULL,
 changes jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 restored_by text NOT NULL DEFAULT '',
 restored_at timestamptz,
 CHECK ((restored_at IS NULL) = (restored_by=''))
);
CREATE INDEX channel_archive_history ON channel_archive_batches(created_at DESC,id DESC);

-- +goose StatementBegin
CREATE FUNCTION preserve_channel_archive() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.restored_at IS NOT NULL OR NEW.restored_at IS NULL
   OR (NEW.id,NEW.actor_id,NEW.created_at,NEW.changes)
     IS DISTINCT FROM (OLD.id,OLD.actor_id,OLD.created_at,OLD.changes) THEN
   RAISE EXCEPTION 'Archive batches only allow a single restoration receipt';
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER preserve_archive BEFORE UPDATE OR DELETE ON channel_archive_batches
 FOR EACH ROW EXECUTE FUNCTION preserve_channel_archive();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM channel_archive_batches) OR EXISTS (SELECT FROM channel_cost_revisions WHERE inherited) THEN
  RAISE EXCEPTION 'Preserve archive history and inherited procurement revisions';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE channel_archive_batches;
DROP FUNCTION preserve_channel_archive();
ALTER TABLE channel_cost_revisions DROP COLUMN inherited;
