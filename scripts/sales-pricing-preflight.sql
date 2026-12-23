-- Read-only. Run on a restored database at schema 127 or later, before
-- activating strict group currency conversion. Includes inactive and currently
-- inaccessible models so future publication / membership changes are visible.
BEGIN READ ONLY;

WITH currencies AS (
  SELECT DISTINCT b.model_id,
    CASE WHEN r->>'settlement' = 'new_api_quota'
           AND coalesce(r->>'gatewayFixedRate', '') = '' THEN 'USD'
         ELSE r #>> '{sale,rates,currency}' END AS currency
  FROM model_price_books b
  JOIN model_price_revisions v ON v.id = b.revision_id
  CROSS JOIN LATERAL jsonb_array_elements(v.rules) r
  UNION
  SELECT b.model_id, item #>> '{saleMoney,currency}'
  FROM model_price_books b
  JOIN model_price_revisions v ON v.id = b.revision_id
  CROSS JOIN LATERAL jsonb_array_elements(v.rules) r
  CROSS JOIN LATERAL jsonb_array_elements(r->'items') item
  WHERE item ? 'saleMoney'
)
SELECT g.id AS group_id, g.name AS group_name, c.model_id AS price_owner,
       m.name AS model, c.currency AS missing_currency
FROM currencies c CROSS JOIN sales_groups g
LEFT JOIN published_models m ON m.id = c.model_id
WHERE CASE c.currency
  WHEN 'CNY' THEN coalesce(nullif(g.models->c.model_id::text->>'pointsPerCny',''), g.points_per_cny)
  WHEN 'USD' THEN coalesce(nullif(g.models->c.model_id::text->>'pointsPerUsd',''), g.points_per_usd)
END = ''
ORDER BY 1, 3, 5;

-- A logical override no longer governs channel-priced publications. Review
-- the actual channels independently; never copy a discount across them blindly.
SELECT g.id AS group_id, p.id AS publication, p.name, r.channel_model_id AS price_owner,
       g.models ? r.channel_model_id::text AS has_channel_override
FROM published_models p
JOIN logical_model_revisions l ON l.model_id=p.id AND l.version=p.version
JOIN logical_model_routes r ON r.model_id=p.id AND r.version=p.version
JOIN sales_groups g ON g.models ? p.id::text
WHERE l.price_policy='channel' AND p.archived_at IS NULL AND r.enabled
ORDER BY 1, 2, 4;

-- Older one-time cost conversions and manually entered add-ons can share the
-- same stored shape. Flag these for review without guessing their provenance.
SELECT b.model_id AS price_owner, m.name, v.version, tier.n AS tier,
       tier.rule #>> '{sale,rates,currency}' AS currency
FROM model_price_books b
JOIN model_price_revisions v ON v.id = b.revision_id
LEFT JOIN published_models m ON m.id = b.model_id
CROSS JOIN LATERAL jsonb_array_elements(v.rules) WITH ORDINALITY tier(rule,n)
WHERE tier.rule #>> '{sale,rates,currency}' IN ('USD','CNY')
  AND coalesce(tier.rule->>'globalVersion','0') = '0'
  AND NOT (tier.rule ? 'autoExtras')
  AND EXISTS (SELECT FROM jsonb_array_elements(tier.rule->'items') item
              WHERE coalesce(item->>'saleRate','') <> ''
              AND NOT (item ? 'saleMoney') AND coalesce(item->>'fixedCredits','false') <> 'true')
ORDER BY 1, 4;

COMMIT;
