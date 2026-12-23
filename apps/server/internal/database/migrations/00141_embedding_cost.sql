-- +goose Up
ALTER TABLE agent_memory_settings
 ADD COLUMN embedding_currency text NOT NULL DEFAULT 'CNY' CHECK (embedding_currency IN ('USD','CNY')),
 ADD COLUMN embedding_cost text NOT NULL DEFAULT '';
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM agent_memory_settings WHERE embedding_cost<>'') THEN
  RAISE EXCEPTION 'Preserve configured embedding costs before downgrade';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE agent_memory_settings DROP COLUMN embedding_cost,DROP COLUMN embedding_currency;
