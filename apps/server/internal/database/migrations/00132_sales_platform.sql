-- +goose Up
CREATE TABLE sales_platform (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 version bigint NOT NULL CHECK (version > 0),
 multiplier_bps bigint NOT NULL CHECK (multiplier_bps BETWEEN 1 AND 1000000),
 models jsonb NOT NULL CHECK (jsonb_typeof(models)='object')
);
INSERT INTO sales_platform (version,multiplier_bps,models) VALUES (1,10000,'{}');
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM sales_platform WHERE version > 1)
   OR EXISTS (SELECT FROM credit_execution_charges WHERE price_snapshot #>> '{sales,effectiveBps}' IS NOT NULL)
 THEN RAISE EXCEPTION 'Restore a coordinated backup to preserve group pricing'; END IF;
END $$;
-- +goose StatementEnd
DROP TABLE sales_platform;
