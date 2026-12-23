-- +goose Up
CREATE TABLE canvases (
 id uuid PRIMARY KEY,
 owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name text NOT NULL,
 revision bigint NOT NULL DEFAULT 0,
 viewport_x double precision NOT NULL DEFAULT 0,
 viewport_y double precision NOT NULL DEFAULT 0,
 viewport_zoom double precision NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX canvases_owner_recent ON canvases(owner_id,updated_at DESC,id);
ALTER TABLE image_tasks ADD COLUMN canvas_id uuid REFERENCES canvases(id);
CREATE INDEX image_tasks_canvas ON image_tasks(canvas_id,node_id,created_at DESC);
CREATE TABLE canvas_nodes (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 type text NOT NULL CHECK(type IN ('text','image','video')),
 schema_version integer NOT NULL CHECK(schema_version=1),
 name text NOT NULL,
 position_x double precision NOT NULL,
 position_y double precision NOT NULL,
 width double precision NOT NULL CHECK(width>0),
 height double precision NOT NULL CHECK(height>0),
 z_index integer NOT NULL DEFAULT 0,
 data jsonb NOT NULL,
 last_task_id uuid REFERENCES image_tasks(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(canvas_id,id)
);
CREATE TABLE canvas_edges (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 source_node_id uuid NOT NULL,
 target_node_id uuid NOT NULL,
 source_port_id text NOT NULL,
 target_port_id text NOT NULL,
 input_order integer NOT NULL CHECK(input_order>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(canvas_id,id),
 FOREIGN KEY(canvas_id,source_node_id) REFERENCES canvas_nodes(canvas_id,id) ON DELETE CASCADE,
 FOREIGN KEY(canvas_id,target_node_id) REFERENCES canvas_nodes(canvas_id,id) ON DELETE CASCADE,
 UNIQUE(canvas_id,source_node_id,target_node_id) DEFERRABLE INITIALLY DEFERRED,
 UNIQUE(canvas_id,target_node_id,input_order) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE canvas_node_assets (
 canvas_id uuid NOT NULL,
 node_id uuid NOT NULL,
 asset_id uuid NOT NULL REFERENCES image_assets(id),
 PRIMARY KEY(canvas_id,node_id,asset_id),
 FOREIGN KEY(canvas_id,node_id) REFERENCES canvas_nodes(canvas_id,id) ON DELETE CASCADE
);
CREATE TABLE canvas_edit_leases (
 canvas_id uuid PRIMARY KEY REFERENCES canvases(id) ON DELETE CASCADE,
 session_id uuid,
 generation bigint NOT NULL DEFAULT 0,
 expires_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE canvas_save_requests (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 request_hash text NOT NULL,
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(canvas_id,request_id)
);

-- +goose Down
DROP TABLE canvas_save_requests,canvas_edit_leases,canvas_node_assets,canvas_edges,canvas_nodes;
DROP INDEX image_tasks_canvas;
ALTER TABLE image_tasks DROP COLUMN canvas_id;
DROP TABLE canvases;
