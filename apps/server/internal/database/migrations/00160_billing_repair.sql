-- +goose Up
-- Quotes remain immutable. Only unused drafts with identical authorization may be reused.
ALTER TABLE credit_quotes ADD COLUMN draft_key text;
CREATE INDEX credit_quote_draft ON credit_quotes (actor_id, draft_key, expires_at DESC) WHERE draft_key IS NOT NULL;
CREATE INDEX credit_exec_report ON credit_execution_charges (created_at, id) WHERE NOT is_budget;
CREATE INDEX credit_terminal_event ON credit_execution_events (charge_id, created_at) WHERE state IN ('settled','released');

-- One dispatch per root. Unknown receipts must never cause a second paid title request.
CREATE TABLE agent_title_usage (
 run_id uuid PRIMARY KEY,
 connection_id text NOT NULL,
 model text NOT NULL,
 outcome text NOT NULL CHECK (outcome IN ('unknown','failed','received')),
 input_tokens bigint CHECK (input_tokens >= 0),
 output_tokens bigint CHECK (output_tokens >= 0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_title_usage_created ON agent_title_usage (created_at);

-- +goose Down
DROP TABLE agent_title_usage;
DROP INDEX credit_terminal_event;
DROP INDEX credit_exec_report;
DROP INDEX credit_quote_draft;
ALTER TABLE credit_quotes DROP COLUMN draft_key;
