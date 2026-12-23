-- +goose Up
ALTER TABLE credit_execution_charges
 DROP CONSTRAINT credit_execution_charges_check,
 DROP CONSTRAINT credit_execution_enforced_quote,
 DROP CONSTRAINT credit_execution_metered_shadow,
 ADD CONSTRAINT credit_execution_priced_amount CHECK (
   (amount IS NOT NULL) = (pricing_status = 'quoted' OR (pricing_status = 'metered' AND mode = 'enforced'))
   AND (pricing_status NOT IN ('quoted','metered') OR price_revision_id IS NOT NULL)
 ),
 ADD CONSTRAINT credit_execution_enforced_quote CHECK (
   mode <> 'enforced' OR (pricing_status IN ('quoted','metered') AND quote_id IS NOT NULL)
 ),
 ADD CONSTRAINT credit_execution_metered_quote CHECK (
   pricing_status <> 'metered' OR (mode IN ('shadow','enforced') AND (quote_id IS NOT NULL) = (mode = 'enforced'))
 );

-- +goose Down
-- Restoration of the old constraints fails atomically once enforced Token records exist.
ALTER TABLE credit_execution_charges
 DROP CONSTRAINT credit_execution_priced_amount,
 DROP CONSTRAINT credit_execution_enforced_quote,
 DROP CONSTRAINT credit_execution_metered_quote,
 ADD CONSTRAINT credit_execution_charges_check CHECK (
   (pricing_status='quoted' AND amount IS NOT NULL AND price_revision_id IS NOT NULL)
   OR (pricing_status<>'quoted' AND amount IS NULL)
 ),
 ADD CONSTRAINT credit_execution_enforced_quote CHECK (
   mode <> 'enforced' OR (pricing_status = 'quoted' AND quote_id IS NOT NULL)
 ),
 ADD CONSTRAINT credit_execution_metered_shadow CHECK (
   pricing_status <> 'metered' OR (mode = 'shadow' AND price_revision_id IS NOT NULL AND quote_id IS NULL)
 );
