-- +goose Up
CREATE TABLE commerce_reviews (
 id uuid PRIMARY KEY,
 report_id uuid NOT NULL REFERENCES commerce_reports(id),
 item integer NOT NULL CHECK(item>=0),
 actor_id text NOT NULL REFERENCES users(id),
 evidence text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commerce_reviews_report ON commerce_reviews(report_id,item,created_at);
CREATE TRIGGER commerce_reviews_immutable BEFORE UPDATE OR DELETE ON commerce_reviews
 FOR EACH ROW EXECUTE FUNCTION credit_immutable();
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM commerce_reviews) THEN RAISE EXCEPTION 'Preserve reconciliation notes'; END IF;
END $$;
-- +goose StatementEnd
DROP TABLE commerce_reviews;
