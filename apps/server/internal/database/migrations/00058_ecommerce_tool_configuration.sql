-- +goose Up
CREATE TABLE ecommerce_tool_configs (
 tool text PRIMARY KEY CHECK (tool IN ('product-set', 'detail-page', 'hot-seller-replicate', 'product-retouch', 'product-recolor')),
 model_id uuid REFERENCES published_models(id),
 enabled boolean NOT NULL DEFAULT false,
 template_revision text NOT NULL DEFAULT '',
 parameters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(parameters) = 'object'),
 version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (NOT enabled OR (model_id IS NOT NULL AND template_revision <> ''))
);
INSERT INTO ecommerce_tool_configs(tool) VALUES
 ('product-set'), ('detail-page'), ('hot-seller-replicate'), ('product-retouch'), ('product-recolor');

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM ecommerce_tool_configs WHERE version > 0) THEN
  RAISE EXCEPTION 'saved ecommerce tool configuration prevents rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE ecommerce_tool_configs;
