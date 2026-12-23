-- +goose Up
ALTER TABLE credit_execution_charges DROP CONSTRAINT credit_execution_charges_mode_check;
ALTER TABLE credit_execution_charges ADD CONSTRAINT credit_execution_charges_mode_check
 CHECK (mode IN ('shadow','enforced','legacy_exempt'));
ALTER TABLE credit_execution_charges ADD CONSTRAINT credit_execution_enforced_quote
 CHECK (mode <> 'enforced' OR (pricing_status = 'quoted' AND quote_id IS NOT NULL));

-- +goose Down
-- Existing financial records cannot be downgraded to shadow accounting.
ALTER TABLE credit_execution_charges DROP CONSTRAINT credit_execution_enforced_quote;
ALTER TABLE credit_execution_charges DROP CONSTRAINT credit_execution_charges_mode_check;
ALTER TABLE credit_execution_charges ADD CONSTRAINT credit_execution_charges_mode_check
 CHECK (mode IN ('shadow','legacy_exempt'));
