-- +goose Up
ALTER TABLE feishu_connections
  ADD COLUMN selected_user_scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(selected_user_scopes) = 'array'),
  ADD COLUMN selected_tenant_scopes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(selected_tenant_scopes) = 'array');
UPDATE feishu_connections SET selected_user_scopes =
  (CASE WHEN selected_capabilities ? 'read_docx_link' OR selected_capabilities ? 'read_wiki_docx_link'
    THEN '["docx:document:readonly"]'::jsonb ELSE '[]'::jsonb END) ||
  (CASE WHEN selected_capabilities ? 'read_wiki_docx_link'
    THEN '["wiki:wiki:readonly"]'::jsonb ELSE '[]'::jsonb END) ||
  (CASE WHEN jsonb_array_length(selected_capabilities) > 0
    THEN '["offline_access"]'::jsonb ELSE '[]'::jsonb END) ||
  (CASE WHEN selected_capabilities ? 'search_documents'
    THEN '["search:docs:read"]'::jsonb ELSE '[]'::jsonb END) ||
  (CASE WHEN selected_capabilities ? 'browse_files'
    THEN '["space:document:retrieve"]'::jsonb ELSE '[]'::jsonb END) ||
  (CASE WHEN selected_capabilities ? 'search_documents'
    THEN '["drive:drive.metadata:readonly"]'::jsonb ELSE '[]'::jsonb END);

-- +goose Down
ALTER TABLE feishu_connections DROP COLUMN selected_tenant_scopes;
ALTER TABLE feishu_connections DROP COLUMN selected_user_scopes;
