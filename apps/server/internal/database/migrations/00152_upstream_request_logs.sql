-- +goose Up
CREATE TABLE model_upstream_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id text NOT NULL,
  attempt integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('submit','poll','upload','cancel','download','receipt')),
  method text NOT NULL CHECK (method IN ('GET','POST','PUT','PATCH','DELETE','HEAD')),
  status_code integer CHECK (status_code BETWEEN 100 AND 599),
  failure text NOT NULL DEFAULT '' CHECK (failure IN ('','transport','body')),
  duration_ms bigint NOT NULL CHECK (duration_ms >= 0),
  started_at timestamptz NOT NULL,
  FOREIGN KEY (business_id, attempt)
    REFERENCES model_route_attempts (business_id, attempt) ON DELETE CASCADE
);
CREATE INDEX model_upstream_requests_attempt_idx
  ON model_upstream_requests (business_id, attempt, id DESC);
CREATE INDEX model_upstream_requests_kind_idx
  ON model_upstream_requests (business_id, attempt, kind, id DESC);

-- +goose Down
DROP TABLE model_upstream_requests;
