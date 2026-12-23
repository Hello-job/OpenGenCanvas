-- +goose Up
CREATE INDEX model_upstream_requests_report_idx ON model_upstream_requests (started_at DESC, id DESC);
CREATE INDEX model_upstream_requests_report_kind_idx ON model_upstream_requests (kind, started_at DESC, id DESC);

-- +goose Down
DROP INDEX model_upstream_requests_report_kind_idx;
DROP INDEX model_upstream_requests_report_idx;
