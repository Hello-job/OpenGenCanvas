-- +goose Up
ALTER TABLE ecommerce_tool_configs ADD COLUMN allow_resolution_selection boolean NOT NULL DEFAULT false
    CHECK (NOT allow_resolution_selection OR tool = 'product-set');

INSERT INTO image_template_revisions (revision, template_id, snapshot)
SELECT 'initial-product-set-v3', template_id,
       snapshot || '{"revision":"initial-product-set-v3","maxReferences":4}'::jsonb
FROM image_template_revisions
WHERE template_id = 'product-set' AND revision = 'initial-product-set-v2'
ON CONFLICT (revision) DO NOTHING;

-- Keep administrator publications and pending draft edits intact.
UPDATE image_template_configs c
SET published_revision = 'initial-product-set-v3',
    draft = CASE WHEN c.draft = (r.snapshot || '{"revision":""}'::jsonb)
                 THEN c.draft || '{"maxReferences":4}'::jsonb ELSE c.draft END,
    version = c.version + 1, updated_at = now()
FROM image_template_revisions r
WHERE c.id = 'product-set' AND c.published_revision = 'initial-product-set-v2'
  AND r.revision = c.published_revision;

-- +goose Down
ALTER TABLE ecommerce_tool_configs DROP COLUMN allow_resolution_selection;

UPDATE image_template_configs c
SET published_revision = 'initial-product-set-v2',
    draft = CASE WHEN c.draft = (r.snapshot || '{"revision":""}'::jsonb)
                 THEN c.draft || '{"maxReferences":3}'::jsonb ELSE c.draft END,
    version = c.version + 1, updated_at = now()
FROM image_template_revisions r
WHERE c.id = 'product-set' AND c.published_revision = 'initial-product-set-v3'
  AND r.revision = c.published_revision;
-- Versions accepted with the four-reference template retain their immutable revision.
