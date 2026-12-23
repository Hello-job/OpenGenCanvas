-- +goose Up
ALTER TABLE image_tasks ADD COLUMN canvas_node_prompt text;

CREATE TABLE agent_canvas_result_receipts (
 canvas_id uuid NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
 node_id uuid NOT NULL,
 task_id uuid NOT NULL REFERENCES image_tasks(id) ON DELETE CASCADE,
 asset_id uuid NOT NULL,
 request_id uuid NOT NULL,
 revision bigint NOT NULL,
 PRIMARY KEY (canvas_id,node_id,task_id,asset_id),
 FOREIGN KEY (canvas_id,request_id) REFERENCES canvas_save_requests(canvas_id,request_id)
   ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- Only an original committed batch with the matching node, task and task-owned
-- asset proves that a historical Agent delivery reached the canvas.
INSERT INTO agent_canvas_result_receipts (canvas_id,node_id,task_id,asset_id,request_id,revision)
SELECT DISTINCT ON (m.canvas_id,m.canvas_node_id,t.id,a.id)
 m.canvas_id,m.canvas_node_id,t.id,a.id,s.request_id,(s.response->'canvas'->>'revision')::bigint
FROM agent_media_requests m
JOIN agent_runs r ON r.id=m.run_id
JOIN image_tasks t ON t.id=m.generation_task_id AND t.canvas_id=m.canvas_id AND t.node_id=m.canvas_node_id
JOIN canvas_save_requests s ON s.canvas_id=m.canvas_id AND s.user_id=m.user_id
 AND s.created_at>=t.created_at AND (r.finished_at IS NULL OR s.created_at<=r.finished_at)
CROSS JOIN LATERAL jsonb_array_elements(
 CASE WHEN jsonb_typeof(s.response->'nodes'->'updated')='array' THEN s.response->'nodes'->'updated' ELSE '[]'::jsonb END
) n
JOIN LATERAL (
 SELECT id FROM image_assets WHERE t.kind='image' AND task_id=t.id AND id::text=n->'data'->>'assetId'
 UNION ALL
 SELECT id FROM video_assets WHERE t.kind='video' AND task_id=t.id AND id::text=n->'data'->>'assetId'
 UNION ALL
 SELECT id FROM audio_assets WHERE t.kind='audio' AND task_id=t.id AND id::text=n->'data'->>'assetId'
) a ON true
WHERE m.status='approved' AND t.status='succeeded' AND n->>'id'=m.canvas_node_id::text
 AND n->>'taskId'=t.id::text AND n->'data'->'outputSelection' IS NULL
ORDER BY m.canvas_id,m.canvas_node_id,t.id,a.id,s.created_at,s.request_id;

-- +goose Down
DROP TABLE agent_canvas_result_receipts;
ALTER TABLE image_tasks DROP COLUMN canvas_node_prompt;
