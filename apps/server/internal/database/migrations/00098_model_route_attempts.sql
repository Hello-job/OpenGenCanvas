-- +goose Up
-- Historical identifiers survive channel archival and account cleanup, like credit execution events.
CREATE TABLE model_route_attempts (
  business_id text NOT NULL,
  attempt integer NOT NULL CHECK (attempt > 0),
  channel_model_id uuid NOT NULL,
  channel_revision text NOT NULL DEFAULT '',
  connection_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN (
    'submitting','rejected','processing','saving','succeeded','failed','uncertain','skipped'
  )),
  reason text NOT NULL DEFAULT '',
  upstream_request_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, attempt),
  UNIQUE (business_id, channel_model_id)
);
ALTER TABLE image_tasks ADD COLUMN route_attempt integer NOT NULL DEFAULT 1 CHECK (route_attempt > 0);

-- Mirror every committed task transition, including later manual archival recovery.
-- Choosing a new channel closes the old attempt in Go before advancing route_attempt.
-- +goose StatementBegin
CREATE FUNCTION mirror_media_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE model_route_attempts
     SET status=NEW.status, reason=NEW.error_code, upstream_request_id=NEW.upstream_task_id,
         updated_at=now()
   WHERE business_id='media:' || NEW.id::text AND attempt=NEW.route_attempt
     AND status NOT IN ('rejected','skipped');
  RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER mirror_media_attempt AFTER UPDATE OF status, error_code, upstream_task_id ON image_tasks
  FOR EACH ROW WHEN (NEW.status <> 'queued') EXECUTE FUNCTION mirror_media_attempt();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM model_route_attempts) THEN
    RAISE EXCEPTION 'Retain dispatch history and dual-read workers while route attempts exist';
  END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER mirror_media_attempt ON image_tasks;
DROP FUNCTION mirror_media_attempt();
ALTER TABLE image_tasks DROP COLUMN route_attempt;
DROP TABLE model_route_attempts;
