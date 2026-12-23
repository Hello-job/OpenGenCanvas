-- +goose Up
ALTER TABLE canvas_save_requests ADD COLUMN content_hash text NOT NULL DEFAULT '';
CREATE TABLE agent_canvas_operations (
 id uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES agent_runs(id),
 session_id uuid NOT NULL REFERENCES agent_sessions(id),
 user_id text NOT NULL REFERENCES users(id),
 canvas_id uuid NOT NULL REFERENCES canvases(id),
 step_id bigint NOT NULL UNIQUE REFERENCES agent_steps(id),
 kind text NOT NULL CHECK(kind IN ('edit','media_prepare')),
 permission_mode text NOT NULL CHECK(permission_mode IN ('manual','automatic')),
 batch jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applied','rejected','conflict','cancelled')),
 error_code text NOT NULL DEFAULT '',
 result_revision bigint,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_canvas_operations_canvas ON agent_canvas_operations(user_id,canvas_id,created_at);
ALTER TABLE agent_media_requests ADD COLUMN input_asset_ids jsonb NOT NULL DEFAULT '[]';
ALTER TABLE agent_media_requests ADD COLUMN canvas_operation_id uuid REFERENCES agent_canvas_operations(id);
-- +goose Down
ALTER TABLE agent_media_requests DROP COLUMN canvas_operation_id;
ALTER TABLE agent_media_requests DROP COLUMN input_asset_ids;
DROP TABLE agent_canvas_operations;
ALTER TABLE canvas_save_requests DROP COLUMN content_hash;
