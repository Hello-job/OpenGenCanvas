-- +goose Up
ALTER TABLE image_tasks ADD COLUMN image_template jsonb;
ALTER TABLE image_tasks ADD CONSTRAINT image_task_template_source CHECK (
  image_template IS NULL OR (source='image-generator' AND kind='image' AND
    jsonb_typeof(image_template)='object' AND image_template ? 'id' AND image_template ? 'revision')
);
ALTER TABLE image_tasks DROP CONSTRAINT image_style_snapshot;
ALTER TABLE image_tasks ADD CONSTRAINT image_style_snapshot CHECK (
  (image_style='null'::jsonb AND (user_prompt='' OR product_set IS NOT NULL OR image_template IS NOT NULL)) OR
  (source='image-generator' AND product_set IS NULL AND jsonb_typeof(image_style)='object' AND
    (length(user_prompt)>0 OR image_template IS NOT NULL) AND image_style ? 'id' AND
    image_style ? 'revision' AND image_style ? 'promptTemplate')
);
-- +goose StatementBegin
CREATE FUNCTION protect_image_template_task_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.image_template IS NOT NULL OR NEW.image_template IS NOT NULL) AND
    ROW(NEW.image_template,NEW.user_prompt,NEW.prompt,NEW.parameters,NEW.input_asset_ids,
      NEW.model_id,NEW.template_revision,NEW.scope_id,NEW.user_id)
    IS DISTINCT FROM ROW(OLD.image_template,OLD.user_prompt,OLD.prompt,OLD.parameters,OLD.input_asset_ids,
      OLD.model_id,OLD.template_revision,OLD.scope_id,OLD.user_id) THEN
    RAISE EXCEPTION 'image template task snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER image_template_task_immutable BEFORE UPDATE ON image_tasks
  FOR EACH ROW EXECUTE FUNCTION protect_image_template_task_snapshot();
CREATE TABLE image_template_configs (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 80),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft)='object'),
  published_revision text,
  enabled boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000),
  published_sort_order integer NOT NULL DEFAULT 0,
  created_by text REFERENCES users(id),
  updated_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE image_template_revisions (
  revision text PRIMARY KEY,
  template_id text NOT NULL REFERENCES image_template_configs(id),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  published_by text REFERENCES users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, revision)
);
ALTER TABLE image_template_configs ADD CONSTRAINT image_template_publication
  FOREIGN KEY (id,published_revision) REFERENCES image_template_revisions(template_id,revision)
  DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE image_template_cover_assets (
  asset_id uuid PRIMARY KEY REFERENCES image_assets(id),
  user_id text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX image_template_catalog ON image_template_configs(enabled,published_sort_order,id);
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('product-set','{"id":"product-set","name":"商品组图","category":"ecommerce","revision":"","prompt":"","productTool":"product-set","previewUrl":"/image-templates/product-set.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":3,"variables":[]}'::jsonb,0,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('3993429744854975369673fc4af3feb246f7896471d6dc403f5c9ea1215530a8','product-set','{"id":"product-set","name":"商品组图","category":"ecommerce","revision":"3993429744854975369673fc4af3feb246f7896471d6dc403f5c9ea1215530a8","prompt":"","productTool":"product-set","previewUrl":"/image-templates/product-set.png"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-product-set-v2','product-set','{"id":"product-set","name":"商品组图","category":"ecommerce","revision":"initial-product-set-v2","prompt":"","productTool":"product-set","previewUrl":"/image-templates/product-set.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":3,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-product-set-v2' WHERE id='product-set';
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('detail-page','{"id":"detail-page","name":"商品长图","category":"ecommerce","revision":"","prompt":"","productTool":"detail-page","previewUrl":"/image-templates/detail-page-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":3,"variables":[]}'::jsonb,10,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('03a42015c091634c5a719575c55922d60929ec70fa680ab30b9316a696054b88','detail-page','{"id":"detail-page","name":"商品长图","category":"ecommerce","revision":"03a42015c091634c5a719575c55922d60929ec70fa680ab30b9316a696054b88","prompt":"","productTool":"detail-page","previewUrl":"/ecommerce-examples/detail-page-1-2-1.webp"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-detail-page-v2','detail-page','{"id":"detail-page","name":"商品长图","category":"ecommerce","revision":"initial-detail-page-v2","prompt":"","productTool":"detail-page","previewUrl":"/image-templates/detail-page-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":3,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-detail-page-v2' WHERE id='detail-page';
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('hot-seller-replicate','{"id":"hot-seller-replicate","name":"构图复刻","category":"ecommerce","revision":"","prompt":"","productTool":"hot-seller-replicate","previewUrl":"/image-templates/hot-seller-replicate-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":2,"maxReferences":4,"variables":[]}'::jsonb,20,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('7a2cb2c135319a71c8f18cd224fe45cdfd494b3fabdb951eb83c50fdbf43fe67','hot-seller-replicate','{"id":"hot-seller-replicate","name":"构图复刻","category":"ecommerce","revision":"7a2cb2c135319a71c8f18cd224fe45cdfd494b3fabdb951eb83c50fdbf43fe67","prompt":"","productTool":"hot-seller-replicate","previewUrl":"/ecommerce-examples/hot-seller-replicate-1-2.webp"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-hot-seller-replicate-v2','hot-seller-replicate','{"id":"hot-seller-replicate","name":"构图复刻","category":"ecommerce","revision":"initial-hot-seller-replicate-v2","prompt":"","productTool":"hot-seller-replicate","previewUrl":"/image-templates/hot-seller-replicate-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":2,"maxReferences":4,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-hot-seller-replicate-v2' WHERE id='hot-seller-replicate';
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('product-retouch','{"id":"product-retouch","name":"产品精修","category":"ecommerce","revision":"","prompt":"","productTool":"product-retouch","previewUrl":"/image-templates/product-retouch-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":1,"variables":[]}'::jsonb,30,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('49c03c19d29e79974e7bbfaece27c238d6d7b093902db7db8d89a757b57af6cf','product-retouch','{"id":"product-retouch","name":"产品精修","category":"ecommerce","revision":"49c03c19d29e79974e7bbfaece27c238d6d7b093902db7db8d89a757b57af6cf","prompt":"","productTool":"product-retouch","previewUrl":"/ecommerce-examples/product-retouch-1-2.webp"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-product-retouch-v2','product-retouch','{"id":"product-retouch","name":"产品精修","category":"ecommerce","revision":"initial-product-retouch-v2","prompt":"","productTool":"product-retouch","previewUrl":"/image-templates/product-retouch-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":1,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-product-retouch-v2' WHERE id='product-retouch';
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('product-recolor','{"id":"product-recolor","name":"产品换色","category":"ecommerce","revision":"","prompt":"","productTool":"product-recolor","previewUrl":"/image-templates/product-recolor-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":1,"variables":[]}'::jsonb,40,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('36c4303e7e44bd23a42a92104ad0fe8e80ebcbadd7920343d33b1c1ebf8092e9','product-recolor','{"id":"product-recolor","name":"产品换色","category":"ecommerce","revision":"36c4303e7e44bd23a42a92104ad0fe8e80ebcbadd7920343d33b1c1ebf8092e9","prompt":"","productTool":"product-recolor","previewUrl":"/ecommerce-examples/product-recolor-1-2.webp"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-product-recolor-v2','product-recolor','{"id":"product-recolor","name":"产品换色","category":"ecommerce","revision":"initial-product-recolor-v2","prompt":"","productTool":"product-recolor","previewUrl":"/image-templates/product-recolor-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":1,"maxReferences":1,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-product-recolor-v2' WHERE id='product-recolor';
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('product-scene','{"id":"product-scene","name":"场景图","category":"photography","revision":"","prompt":"保留参考中商品的外观、材质和标识，按用户要求进行自然、真实的商业摄影。","previewUrl":"/image-templates/product-scene-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":0,"maxReferences":4,"variables":[]}'::jsonb,50,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('4124d8022d61f142f98e8c4ae9422d852f09263674ade4a2ad8e005de7c8c23e','product-scene','{"id":"product-scene","name":"场景图","category":"photography","revision":"4124d8022d61f142f98e8c4ae9422d852f09263674ade4a2ad8e005de7c8c23e","prompt":"保留参考中商品的外观、材质和标识，按用户要求进行自然、真实的商业摄影。","previewUrl":"/ecommerce-examples/product-set-1-3.webp"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-product-scene-v2','product-scene','{"id":"product-scene","name":"场景图","category":"photography","revision":"initial-product-scene-v2","prompt":"保留参考中商品的外观、材质和标识，按用户要求进行自然、真实的商业摄影。","previewUrl":"/image-templates/product-scene-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":0,"maxReferences":4,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-product-scene-v2' WHERE id='product-scene';
INSERT INTO image_template_configs(id,draft,sort_order,enabled) VALUES ('poster','{"id":"poster","name":"海报","category":"poster","revision":"","prompt":"按用户提供的真实文字与参考设计海报，明确主体、构图与信息层次，不编造宣传事实。","previewUrl":"/image-templates/poster-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":0,"maxReferences":4,"variables":[]}'::jsonb,60,true);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('d99296e35c7391f9238aa57a7b1df2bd504676eea4b141f9ea75418f89c0a8d1','poster','{"id":"poster","name":"海报","category":"poster","revision":"d99296e35c7391f9238aa57a7b1df2bd504676eea4b141f9ea75418f89c0a8d1","prompt":"按用户提供的真实文字与参考设计海报，明确主体、构图与信息层次，不编造宣传事实。","previewUrl":"/image-styles/bauhaus.webp"}'::jsonb);
INSERT INTO image_template_revisions(revision,template_id,snapshot) VALUES ('initial-poster-v2','poster','{"id":"poster","name":"海报","category":"poster","revision":"initial-poster-v2","prompt":"按用户提供的真实文字与参考设计海报，明确主体、构图与信息层次，不编造宣传事实。","previewUrl":"/image-templates/poster-v2.png","defaultPrompt":"","defaultCount":1,"minReferences":0,"maxReferences":4,"variables":[]}'::jsonb);
UPDATE image_template_configs SET published_revision='initial-poster-v2' WHERE id='poster';
UPDATE image_template_configs SET published_sort_order=sort_order;
-- +goose StatementBegin
CREATE FUNCTION protect_image_template_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'published image templates are immutable';
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER image_template_revision_immutable BEFORE UPDATE OR DELETE ON image_template_revisions
  FOR EACH ROW EXECUTE FUNCTION protect_image_template_revision();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM image_template_configs WHERE created_by IS NOT NULL OR version<>1)
    OR EXISTS (SELECT 1 FROM image_template_cover_assets)
    OR EXISTS (SELECT 1 FROM image_tasks WHERE image_template IS NOT NULL) THEN
    RAISE EXCEPTION 'managed templates prevent rollback';
  END IF;
END $$;
-- +goose StatementEnd
DROP TABLE image_template_cover_assets;
ALTER TABLE image_template_configs DROP CONSTRAINT image_template_publication;
DROP TABLE image_template_revisions;
DROP TABLE image_template_configs;
DROP FUNCTION protect_image_template_revision();

DROP TRIGGER image_template_task_immutable ON image_tasks;
DROP FUNCTION protect_image_template_task_snapshot();
ALTER TABLE image_tasks DROP CONSTRAINT image_style_snapshot;
ALTER TABLE image_tasks ADD CONSTRAINT image_style_snapshot CHECK (
  (image_style='null'::jsonb AND (user_prompt='' OR product_set IS NOT NULL)) OR
  (source='image-generator' AND product_set IS NULL AND jsonb_typeof(image_style)='object' AND
    length(user_prompt)>0 AND image_style ? 'id' AND image_style ? 'revision' AND image_style ? 'promptTemplate')
);
ALTER TABLE image_tasks DROP CONSTRAINT image_task_template_source;
ALTER TABLE image_tasks DROP COLUMN image_template;
