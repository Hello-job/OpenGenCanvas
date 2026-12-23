-- +goose Up
ALTER TABLE image_tasks ADD COLUMN gateway_receipt_check_at timestamptz NOT NULL DEFAULT '-infinity';
CREATE INDEX gateway_media_receipts_due ON image_tasks(gateway_receipt_check_at, updated_at)
 WHERE new_api_receipts AND status='succeeded' AND upstream_task_id<>'';

-- +goose Down
DROP INDEX gateway_media_receipts_due;
ALTER TABLE image_tasks DROP COLUMN gateway_receipt_check_at;
