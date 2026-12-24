-- +goose Up
-- These two releases add optional output controls. Pixel, quality and usage pricing
-- remain unchanged. Keep the previous rows so quotes and jobs retain their snapshots.
CREATE TEMP TABLE canvas_image_revision_pair (
    template_id text PRIMARY KEY,
    old_revision text NOT NULL,
    new_revision text NOT NULL
) ON COMMIT DROP;
INSERT INTO canvas_image_revision_pair VALUES
    ('openai-compatible:gpt-image-2.6-flare', 'openai-images-flare-v5', 'openai-images-flare-v6'),
    ('openai-compatible:gpt-image-2.6-sunburst', 'openai-images-sunburst-v1', 'openai-images-sunburst-v2');

LOCK TABLE model_price_books, model_price_revisions, channel_cost_revisions IN SHARE ROW EXCLUSIVE MODE;
WITH added AS (
    INSERT INTO model_price_revisions(id,model_id,version,template_revision,rules,created_by)
    SELECT gen_random_uuid(), b.model_id, b.version + 1, pair.new_revision,
           previous.rules, 'migration:00166'
    FROM published_models m
    JOIN canvas_image_revision_pair pair ON pair.template_id=m.template_id
    JOIN model_price_books b ON b.model_id=m.id
    JOIN model_price_revisions previous
      ON previous.id=b.revision_id AND previous.model_id=m.id AND previous.version=b.version
    WHERE m.archived_at IS NULL AND previous.template_revision=pair.old_revision
    RETURNING id,model_id,version
)
UPDATE model_price_books b SET revision_id=a.id,version=a.version
FROM added a WHERE a.model_id=b.model_id;

INSERT INTO channel_cost_revisions(id,model_id,version,template_revision,tiers,created_by,inherited)
SELECT gen_random_uuid(),m.id,c.version+1,pair.new_revision,c.tiers,'migration:00166',c.inherited
FROM published_models m
JOIN canvas_image_revision_pair pair ON pair.template_id=m.template_id
JOIN LATERAL (
    SELECT version,template_revision,tiers,inherited FROM channel_cost_revisions
    WHERE model_id=m.id ORDER BY version DESC LIMIT 1
) c ON true
WHERE m.archived_at IS NULL AND c.template_revision=pair.old_revision;

-- +goose Down
-- Do not discard historical prices or move a price pointer past later admin edits.
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT FROM model_price_revisions WHERE created_by='migration:00166')
       OR EXISTS (SELECT FROM channel_cost_revisions WHERE created_by='migration:00166') THEN
        RAISE EXCEPTION 'Preserve immutable image pricing history. Restore a compatible application version.';
    END IF;
END $$;
-- +goose StatementEnd
