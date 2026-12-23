-- +goose Up
CREATE TABLE commerce_reports (
 id uuid PRIMARY KEY,
 day text NOT NULL,
 channel text NOT NULL,
 merchant text NOT NULL,
 status text NOT NULL,
 paid_fen bigint NOT NULL,
 refunded_fen bigint NOT NULL,
 differences jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commerce_report_lookup ON commerce_reports(day,channel,merchant,created_at DESC);
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM commerce_reports) THEN RAISE EXCEPTION 'Preserve reconciliation history before downgrading'; END IF;
END $$;
-- +goose StatementEnd
DROP TABLE commerce_reports;
