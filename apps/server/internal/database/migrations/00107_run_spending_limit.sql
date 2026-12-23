-- +goose Up
ALTER TABLE credit_execution_charges ADD COLUMN run_limit bigint
  CHECK (run_limit IS NULL OR (is_budget AND kind='agent' AND run_limit BETWEEN 1 AND 9000000000000000));
CREATE TRIGGER credit_run_limit_immutable BEFORE UPDATE OF run_limit ON credit_execution_charges
  FOR EACH ROW WHEN (NEW.run_limit IS DISTINCT FROM OLD.run_limit) EXECUTE FUNCTION credit_immutable();

-- +goose Down
DROP TRIGGER credit_run_limit_immutable ON credit_execution_charges;
ALTER TABLE credit_execution_charges DROP COLUMN run_limit;
