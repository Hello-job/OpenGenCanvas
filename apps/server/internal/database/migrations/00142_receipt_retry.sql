-- +goose Up
ALTER TABLE model_route_attempts ADD COLUMN receipt_check_at timestamptz NOT NULL DEFAULT '-infinity';
CREATE INDEX model_receipt_due ON model_route_attempts(receipt_check_at,created_at)
 WHERE upstream_request_id<>'' AND status IN ('succeeded','failed');
CREATE INDEX model_receipt_identity ON model_route_attempts(connection_id,upstream_request_id)
 WHERE upstream_request_id<>'';
-- +goose Down
DROP INDEX model_receipt_identity;
DROP INDEX model_receipt_due;
ALTER TABLE model_route_attempts DROP COLUMN receipt_check_at;
