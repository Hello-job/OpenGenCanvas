-- +goose Up
CREATE UNIQUE INDEX image_tasks_gateway_receipt ON image_tasks (upstream_task_id)
WHERE connection_id = '75202a4d-b91c-41fd-91a9-03edd729a502' AND kind = 'image' AND upstream_task_id <> '';

-- +goose Down
DROP INDEX image_tasks_gateway_receipt;
