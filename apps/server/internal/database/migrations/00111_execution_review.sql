-- +goose Up
-- Reuse immutable execution events. A note never authorizes settlement.
CREATE UNIQUE INDEX credit_review_request ON credit_execution_events(actor_id,event_key)
 WHERE event_key LIKE 'review:%';
CREATE INDEX credit_review_history ON credit_execution_events(charge_id,id DESC)
 WHERE event_key LIKE 'review:%' OR event_key LIKE 'reconcile:%';

-- +goose Down
DROP INDEX credit_review_history;
DROP INDEX credit_review_request;
