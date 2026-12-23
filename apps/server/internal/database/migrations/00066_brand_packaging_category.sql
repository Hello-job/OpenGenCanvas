-- +goose Up
ALTER TABLE creative_skill_presentations DROP CONSTRAINT creative_skill_presentations_category_check;
ALTER TABLE creative_skill_presentations ADD CONSTRAINT creative_skill_presentations_category_check
 CHECK (category IN ('general', 'drama', 'film', 'animation', 'ecommerce', 'packaging'));
UPDATE creative_skill_presentations SET category = 'packaging', version = version + 1, updated_at = now()
 WHERE skill_id IN ('brand-system-builder', 'mm-brand-visual-system-designer', 'mm-brand-ip-asset-package-design')
 AND category = 'ecommerce';

-- +goose Down
UPDATE creative_skill_presentations SET category = 'ecommerce', version = version + 1, updated_at = now()
 WHERE category = 'packaging';
ALTER TABLE creative_skill_presentations DROP CONSTRAINT creative_skill_presentations_category_check;
ALTER TABLE creative_skill_presentations ADD CONSTRAINT creative_skill_presentations_category_check
 CHECK (category IN ('general', 'drama', 'film', 'animation', 'ecommerce'));
