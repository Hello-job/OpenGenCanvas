-- +goose Up
ALTER TABLE agent_media_requests ADD COLUMN image_acceptance jsonb;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM agent_media_requests WHERE image_acceptance IS NOT NULL) THEN
  RAISE EXCEPTION 'Archive image acceptance receipts before rollback';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE agent_media_requests DROP COLUMN image_acceptance;
