-- +goose Up
-- Display estimates are versioned independently of published tariffs and holds.
CREATE TABLE model_estimate_plugin_revisions (
    model_id uuid NOT NULL REFERENCES published_models(id),
    plugin_id text NOT NULL CHECK (length(plugin_id) BETWEEN 1 AND 80),
    version bigint NOT NULL CHECK (version > 0),
    enabled boolean NOT NULL,
    config jsonb NOT NULL CHECK (jsonb_typeof(config) = 'object'),
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (model_id, plugin_id, version)
);

-- Preserve a previously edited shared configuration as independent copies.
INSERT INTO model_estimate_plugin_revisions(model_id,plugin_id,version,enabled,config,created_by)
SELECT m.id,'gpt-image-2.6-tiers',1,true,s.value->'imageTiers','migration:00168'
FROM published_models m CROSS JOIN platform_settings s
WHERE s.key='runtime_policy' AND jsonb_typeof(s.value->'imageTiers')='object'
  AND m.connection_id IS NOT NULL
  AND (m.template_id IN ('openai-compatible:gpt-image-2.6-sunburst','openai-compatible:gpt-image-2.6-flare',
                         'apimart:gpt-image-2.6-sunburst','apimart:gpt-image-2.6-flare')
       OR m.upstream_model IN ('gpt-image-2.6-sunburst','gpt-image-2.6-flare'));

UPDATE platform_settings SET value=value-'imageTiers', version=version+1, updated_at=now()
WHERE key='runtime_policy' AND value ? 'imageTiers';

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT FROM model_estimate_plugin_revisions) THEN
        RAISE EXCEPTION 'Independent model estimates cannot be merged into one global setting.';
    END IF;
END $$;
-- +goose StatementEnd
DROP TABLE model_estimate_plugin_revisions;
