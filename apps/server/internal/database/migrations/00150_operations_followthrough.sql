-- +goose Up
ALTER TABLE image_tasks ADD COLUMN gateway_request_id text NOT NULL DEFAULT '';
CREATE INDEX media_gateway_request_idx ON image_tasks(connection_id,gateway_request_id)
 WHERE gateway_request_id<>'';
ALTER TABLE model_route_attempts ADD COLUMN encrypted_receipt_route bytea;
ALTER TABLE provider_connections ADD COLUMN sort_order integer NOT NULL DEFAULT 2147483647 CHECK(sort_order>=0);

-- +goose Down
ALTER TABLE provider_connections DROP COLUMN sort_order;
ALTER TABLE model_route_attempts DROP COLUMN encrypted_receipt_route;
DROP INDEX media_gateway_request_idx;
ALTER TABLE image_tasks DROP COLUMN gateway_request_id;
