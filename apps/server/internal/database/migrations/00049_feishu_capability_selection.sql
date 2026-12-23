-- +goose Up
ALTER TABLE feishu_connections ADD COLUMN selected_capabilities jsonb NOT NULL
  DEFAULT '["read_docx_link","read_wiki_docx_link","search_documents","browse_files"]'::jsonb
  CHECK (jsonb_typeof(selected_capabilities) = 'array');
ALTER TABLE feishu_setup_requests ADD COLUMN requested_scopes text NOT NULL
  DEFAULT 'docx:document:readonly wiki:wiki:readonly offline_access search:docs:read space:document:retrieve drive:drive.metadata:readonly';

-- +goose Down
ALTER TABLE feishu_setup_requests DROP COLUMN requested_scopes;
ALTER TABLE feishu_connections DROP COLUMN selected_capabilities;
