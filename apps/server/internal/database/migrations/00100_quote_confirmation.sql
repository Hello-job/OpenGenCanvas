-- +goose Up
-- Old quotes remain readable by the reservation ledger. Interactive confirmation
-- requires the mode and selected connection to match the original preview.
ALTER TABLE credit_quotes ADD COLUMN confirmation_hash text;
-- +goose Down
ALTER TABLE credit_quotes DROP COLUMN confirmation_hash;
