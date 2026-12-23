-- Run on the pre-upgrade database (104 through 108). Read-only.
-- All overflow counters must be zero. Rehearse Goose on a restore to check nested rates.
BEGIN READ ONLY;
SELECT count(*) AS oversized_wallets FROM (
 SELECT scope_id FROM credit_accounts GROUP BY scope_id
 HAVING sum(available::numeric+reserved)>9000000000000
) w;
SELECT count(*) FILTER (WHERE amount>9000000000000) AS oversized_quotes FROM credit_quotes;
SELECT count(*) FILTER (WHERE amount>9000000000000 OR consumed>9000000000000) AS oversized_orders,
 count(*) FILTER (WHERE state IN ('reserved','uncertain')) AS open_orders FROM credit_execution_charges;
SELECT count(*) AS wallets,coalesce(sum(available),0) AS available_milli,coalesce(sum(reserved),0) AS reserved_milli
 FROM credit_accounts;
SELECT count(*) AS unbalanced_accounts FROM credit_accounts a LEFT JOIN (
 SELECT account_id,sum(available_delta) AS available,sum(reserved_delta) AS reserved
 FROM credit_entries GROUP BY account_id
) e ON e.account_id=a.id
WHERE a.available<>coalesce(e.available,0) OR a.reserved<>coalesce(e.reserved,0);
COMMIT;
