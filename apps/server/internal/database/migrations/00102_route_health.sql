-- +goose Up
ALTER TABLE logical_model_revisions ADD COLUMN routing_mode text NOT NULL DEFAULT 'stable'
    CHECK (routing_mode IN ('stable', 'request'));
ALTER TABLE provider_circuits ADD COLUMN reason text NOT NULL DEFAULT '';
CREATE TABLE model_circuits (
    model_id uuid PRIMARY KEY REFERENCES published_models(id) ON DELETE CASCADE,
    failures integer NOT NULL DEFAULT 0,
    window_started_at timestamptz NOT NULL DEFAULT now(),
    open_until timestamptz,
    reason text NOT NULL DEFAULT ''
);
CREATE INDEX model_route_attempts_by_time ON model_route_attempts (created_at, channel_model_id);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM logical_model_revisions WHERE routing_mode='request') THEN
    RAISE EXCEPTION 'Retain the routing mode while per-request revisions exist';
  END IF;
END $$;
-- +goose StatementEnd
DROP INDEX model_route_attempts_by_time;
DROP TABLE model_circuits;
ALTER TABLE provider_circuits DROP COLUMN reason;
ALTER TABLE logical_model_revisions DROP COLUMN routing_mode;
