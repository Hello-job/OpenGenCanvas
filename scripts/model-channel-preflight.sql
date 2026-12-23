-- Run with psql -X -v ON_ERROR_STOP=1 against the pre-upgrade database.
-- Do not print names, prompts, request IDs from providers, URLs, headers, keys or price payloads.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF (SELECT max(version_id) FROM goose_db_version WHERE is_applied) IS DISTINCT FROM 94 THEN
    RAISE EXCEPTION 'Expected OpenGenCanvas schema 94 before the channel upgrade';
  END IF;
END $$;

-- Existing public IDs and price owners stay in place. No automatic logical grouping.
SELECT m.id AS old_model_id, m.id AS direct_model_id, m.connection_id,
       m.version AS model_version, m.enabled AS model_enabled, c.enabled AS channel_enabled,
       m.archived_at IS NOT NULL AS archived,
       CASE WHEN c.id = '75202a4d-b91c-41fd-91a9-03edd729a502' THEN 'review_legacy_switches'
            ELSE 'keep' END AS visibility,
       CASE WHEN c.base_url !~ '^https://' THEN 'check_exact_deployment_target'
            ELSE 'verify_public_egress_or_pinned_target' END AS network_check,
       octet_length(c.encrypted_key) = 0 AS check_legacy_token,
       b.version AS book_version, p.id AS current_price_revision,
       CASE WHEN p.id IS NULL THEN 'missing'
            WHEN p.rules->0->>'settlement' IS DISTINCT FROM 'new_api_quota' THEN 'platform'
            WHEN coalesce(p.rules->0->>'gatewayFixedRate','') = '' THEN 'requires_receipt'
            ELSE 'fixed_or_free' END AS price_kind
FROM published_models m JOIN provider_connections c ON c.id=m.connection_id
LEFT JOIN model_price_books b ON b.model_id=m.id
LEFT JOIN model_price_revisions p ON p.id=b.revision_id
ORDER BY m.id;

-- Original encrypted execution snapshots remain authoritative.
SELECT 'media' AS kind, id, model_id, connection_id, status,
       connection_id='75202a4d-b91c-41fd-91a9-03edd729a502' AND kind='image' AS chat_image
FROM image_tasks WHERE status NOT IN ('succeeded','failed')
UNION ALL
SELECT 'agent', id, model_id, connection_id, status, false
FROM agent_runs WHERE status NOT IN ('succeeded','failed','cancelled','interrupted')
ORDER BY 1,2;

-- Includes unresolved child calls after their parent finished.
SELECT id AS charge_id, price_revision_id, mode, state, supplier_bill IS NOT NULL AS has_bill
FROM credit_execution_charges WHERE state IN ('reserved','uncertain') ORDER BY id;
COMMIT;
