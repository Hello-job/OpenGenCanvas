-- +goose Up
-- Preserve the former four-image contract for already configured vision models.
-- Increment the catalogue revision; accepted encrypted snapshots remain unchanged.
UPDATE published_models
SET chat_config = chat_config || jsonb_build_object('maxImages', CASE WHEN chat_config->>'supportsImages' = 'true' THEN 4 ELSE 0 END),
    version = version + 1,
    updated_at = CURRENT_TIMESTAMP
WHERE template_id = 'openai-compatible:chat' AND NOT (chat_config ? 'maxImages');

-- +goose Down
UPDATE published_models
SET chat_config = chat_config - 'maxImages', version = version + 1, updated_at = CURRENT_TIMESTAMP
WHERE template_id = 'openai-compatible:chat' AND chat_config ? 'maxImages';
