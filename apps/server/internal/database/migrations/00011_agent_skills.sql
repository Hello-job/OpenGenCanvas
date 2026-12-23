-- +goose Up
ALTER TABLE agent_sessions
 ADD COLUMN skill_id text NOT NULL DEFAULT '',
 ADD COLUMN title text NOT NULL DEFAULT '';
ALTER TABLE agent_runs
 ADD COLUMN skill_id text NOT NULL DEFAULT '',
 ADD COLUMN skill_revision text NOT NULL DEFAULT '';
-- Instructions are frozen in the existing encrypted run snapshot, not in River args.

-- +goose Down
ALTER TABLE agent_runs DROP COLUMN skill_revision, DROP COLUMN skill_id;
ALTER TABLE agent_sessions DROP COLUMN title, DROP COLUMN skill_id;
