-- +goose Up
-- Existing prices and canvas selections refer to the previous row version.
ALTER TABLE published_models ADD COLUMN chat_revision bigint;
UPDATE published_models SET chat_revision=version WHERE chat_config IS NOT NULL;
-- +goose StatementBegin
CREATE FUNCTION maintain_chat_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.chat_config IS DISTINCT FROM OLD.chat_config
     OR NEW.upstream_model IS DISTINCT FROM OLD.upstream_model THEN
    NEW.chat_revision := NEW.version;
  ELSE
    NEW.chat_revision := COALESCE(OLD.chat_revision, OLD.version);
  END IF;
  RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER maintain_chat_revision BEFORE INSERT OR UPDATE ON published_models
  FOR EACH ROW WHEN (NEW.chat_config IS NOT NULL) EXECUTE FUNCTION maintain_chat_revision();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM published_models WHERE chat_revision <> version) THEN
    RAISE EXCEPTION 'Keep the capability revision while chat selections depend on it';
  END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER maintain_chat_revision ON published_models;
DROP FUNCTION maintain_chat_revision();
ALTER TABLE published_models DROP COLUMN chat_revision;
