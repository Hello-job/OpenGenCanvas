-- +goose Up
-- Keep the original identifiers, revision pointers and wallet history. An
-- environment token or a pre-channel visibility switch has no per-channel
-- authorization. Record those exceptions before pausing them for review.
CREATE TABLE channel_cutover_review (
    connection_id uuid PRIMARY KEY,
    previous_version bigint NOT NULL,
    was_enabled boolean NOT NULL,
    missing_key boolean NOT NULL,
    visibility_pending boolean NOT NULL
);
INSERT INTO channel_cutover_review
SELECT id, version, enabled, octet_length(encrypted_key) = 0, legacy_visibility_pending
FROM provider_connections
WHERE deleted_at IS NULL AND (legacy_visibility_pending OR (enabled AND octet_length(encrypted_key) = 0));

UPDATE provider_connections SET enabled=false, version=version+1, updated_at=now()
WHERE enabled AND id IN (SELECT connection_id FROM channel_cutover_review);
ALTER TABLE provider_connections DROP COLUMN legacy_visibility_pending;
ALTER TABLE provider_connections ADD CONSTRAINT enabled_channel_requires_key
    CHECK (deleted_at IS NOT NULL OR NOT enabled OR octet_length(encrypted_key) > 0);

-- Split complete, unambiguous embedded unit costs once. Do not alter retail
-- revisions, published book pointers, independent costs or frozen executions.
-- Complex formulas, incomplete tariffs and additive meters need review.
CREATE TABLE channel_cost_review (
    model_id uuid PRIMARY KEY,
    price_revision_id uuid NOT NULL
);
CREATE TEMP TABLE offer_cost_split ON COMMIT DROP AS
SELECT p.model_id, p.id, p.template_revision, p.created_by, coalesce(c.version, 0) + 1 AS cost_version,
       jsonb_agg(jsonb_build_object(
           'action', r->>'action', 'when', r->'when',
           'unit', coalesce(nullif(r->>'costUnit',''), r->>'unit'),
           'cost', r->'cost'
       ) ORDER BY pos) AS tiers,
       bool_and(coalesce(
           r->>'action' <> '' AND jsonb_typeof(r->'when') = 'object'
           AND coalesce(nullif(r->>'costUnit',''), r->>'unit') IN ('request','second','kilochars')
           AND r->'cost'->>'currency' IN ('CNY','USD')
           AND jsonb_typeof(r->'cost'->'rate') = 'string'
           AND r->'cost'->>'rate' ~ '^(0|[1-9][0-9]{0,12})([.][0-9]{1,12})?$'
           AND NOT r ?| ARRAY['items','estimate','settlement','autoExtras','globalVersion'],
           false)) AS complete
FROM model_price_books b
JOIN model_price_revisions p ON p.id=b.revision_id AND p.model_id=b.model_id
JOIN published_models m ON m.id=b.model_id
LEFT JOIN LATERAL (
    SELECT version, inherited FROM channel_cost_revisions
    WHERE model_id = b.model_id ORDER BY version DESC LIMIT 1
) c ON true
CROSS JOIN LATERAL jsonb_array_elements(p.rules) WITH ORDINALITY AS rule(r,pos)
WHERE m.connection_id IS NOT NULL AND m.archived_at IS NULL
  AND (c.version IS NULL OR c.inherited)
GROUP BY p.model_id,p.id,p.template_revision,p.created_by,c.version
HAVING bool_or(r ? 'cost' OR r->'estimate' ? 'cost' OR jsonb_path_exists(r,'$.items[*].costRate'));

INSERT INTO channel_cost_revisions(id,model_id,version,template_revision,tiers,created_by)
SELECT gen_random_uuid(),model_id,cost_version,template_revision,
       CASE WHEN complete THEN tiers ELSE '[]'::jsonb END, created_by
FROM offer_cost_split;
INSERT INTO channel_cost_review(model_id,price_revision_id)
SELECT model_id,id FROM offer_cost_split WHERE NOT complete;

-- This is a use permission, not a change to the model's billing capabilities.
-- Preserve old chat revisions even when sort edits have advanced the row version.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION maintain_chat_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR (NEW.chat_config - 'allowScript') IS DISTINCT FROM (OLD.chat_config - 'allowScript')
     OR NEW.upstream_model IS DISTINCT FROM OLD.upstream_model THEN
    NEW.chat_revision := NEW.version;
  ELSE
    NEW.chat_revision := COALESCE(OLD.chat_revision, OLD.version);
  END IF;
  RETURN NEW;
END $$;
-- +goose StatementEnd
UPDATE published_models
SET chat_config = chat_config || '{"allowScript":true}'::jsonb
WHERE template_id='openai-compatible:chat'
  AND upstream_model IN ('gpt-6.1-sol','gemini-4-argon','claude-opus-5-5')
  AND NOT chat_config ? 'allowScript';

-- Prior alias suggestions remain available for audit only. An old selection
-- cannot establish authorization to run a different model.
ALTER TABLE logical_model_revisions RENAME COLUMN legacy_ids TO retired_aliases;

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION maintain_chat_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.chat_config IS DISTINCT FROM OLD.chat_config
     OR NEW.upstream_model IS DISTINCT FROM OLD.upstream_model THEN
    NEW.chat_revision := NEW.version;
  ELSE
    NEW.chat_revision := COALESCE(OLD.chat_revision, OLD.version);
  END IF;
  RETURN NEW;
END $$;
-- +goose StatementEnd
-- Retain all immutable cost revisions for existing executions.
DROP TABLE channel_cost_review;
ALTER TABLE logical_model_revisions RENAME COLUMN retired_aliases TO legacy_ids;
ALTER TABLE provider_connections DROP CONSTRAINT enabled_channel_requires_key;
ALTER TABLE provider_connections ADD COLUMN legacy_visibility_pending boolean NOT NULL DEFAULT false;
-- Never re-enable a connection as a side effect of a schema rollback.
UPDATE provider_connections c SET legacy_visibility_pending=true
FROM channel_cutover_review r WHERE c.id=r.connection_id AND r.visibility_pending AND NOT c.enabled;
DROP TABLE channel_cutover_review;
