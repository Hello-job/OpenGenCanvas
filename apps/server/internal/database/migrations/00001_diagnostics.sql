-- +goose Up
CREATE TABLE diagnostic_runs (
    id text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
);

-- +goose Down
DROP TABLE diagnostic_runs;
