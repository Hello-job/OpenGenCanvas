-- +goose Up
ALTER TABLE creative_skill_presentations DROP CONSTRAINT creative_skill_presentations_category_check;
ALTER TABLE creative_skill_presentations ADD CONSTRAINT creative_skill_presentations_category_check
 CHECK (category IN ('general', 'drama', 'film', 'animation', 'ecommerce', 'packaging', 'ip'));

-- +goose Down
UPDATE creative_skill_presentations SET category = 'general', version = version + 1, updated_at = now()
 WHERE category = 'ip';
ALTER TABLE creative_skill_presentations DROP CONSTRAINT creative_skill_presentations_category_check;
ALTER TABLE creative_skill_presentations ADD CONSTRAINT creative_skill_presentations_category_check
 CHECK (category IN ('general', 'drama', 'film', 'animation', 'ecommerce', 'packaging'));
