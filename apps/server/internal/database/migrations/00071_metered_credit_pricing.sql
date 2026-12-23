-- +goose Up
ALTER TABLE credit_execution_charges DROP CONSTRAINT credit_execution_charges_pricing_status_check;
ALTER TABLE credit_execution_charges ADD CONSTRAINT credit_execution_charges_pricing_status_check
 CHECK (pricing_status IN ('quoted','metered','unpriced','unsupported','legacy_exempt'));
ALTER TABLE credit_execution_charges ADD CONSTRAINT credit_execution_metered_shadow
 CHECK (pricing_status <> 'metered' OR (mode = 'shadow' AND price_revision_id IS NOT NULL AND quote_id IS NULL));
ALTER TABLE credit_execution_charges ADD COLUMN supplier_bill jsonb
 CHECK (supplier_bill IS NULL OR jsonb_typeof(supplier_bill) = 'object');
-- +goose StatementBegin
CREATE FUNCTION credit_supplier_bill_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.supplier_bill IS NOT NULL AND NEW.supplier_bill IS DISTINCT FROM OLD.supplier_bill THEN
  RAISE EXCEPTION 'immutable supplier bill';
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER credit_supplier_bill_immutable BEFORE UPDATE OF supplier_bill ON credit_execution_charges
 FOR EACH ROW EXECUTE FUNCTION credit_supplier_bill_guard();

-- +goose Down
DROP TRIGGER credit_supplier_bill_immutable ON credit_execution_charges;
DROP FUNCTION credit_supplier_bill_guard();
ALTER TABLE credit_execution_charges DROP COLUMN supplier_bill;
ALTER TABLE credit_execution_charges DROP CONSTRAINT credit_execution_metered_shadow;
ALTER TABLE credit_execution_charges DROP CONSTRAINT credit_execution_charges_pricing_status_check;
ALTER TABLE credit_execution_charges ADD CONSTRAINT credit_execution_charges_pricing_status_check
 CHECK (pricing_status IN ('quoted','unpriced','unsupported','legacy_exempt'));
