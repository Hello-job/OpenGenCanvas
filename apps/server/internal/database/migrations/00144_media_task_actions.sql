-- +goose Up
ALTER TABLE image_tasks ADD COLUMN recovery_result_verified boolean;
CREATE TABLE media_task_actions (
 id uuid PRIMARY KEY,
 task_id uuid NOT NULL REFERENCES image_tasks(id) ON DELETE CASCADE,
 actor_id text NOT NULL,
 operation text NOT NULL CHECK(operation IN ('cancel','recover')),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','checking','confirmed','completed','failed','uncertain')),
 code text NOT NULL DEFAULT '',
 has_evidence boolean NOT NULL DEFAULT false,
 upstream_hash text NOT NULL DEFAULT '',
 encrypted_override bytea,
 route_attempt integer NOT NULL,
 dispatch_started boolean NOT NULL DEFAULT false,
 verified boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX media_task_actions_active ON media_task_actions(task_id) WHERE status IN ('queued','checking');
CREATE UNIQUE INDEX media_task_actions_upstream ON media_task_actions(upstream_hash)
 WHERE upstream_hash <> '' AND status IN ('queued','checking','completed');
CREATE INDEX media_task_actions_history ON media_task_actions(task_id,created_at DESC,id DESC);

-- +goose Down
DROP TABLE media_task_actions;
ALTER TABLE image_tasks DROP COLUMN recovery_result_verified;
