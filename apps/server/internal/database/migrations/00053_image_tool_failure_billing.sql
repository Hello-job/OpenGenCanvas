-- +goose Up
-- A durable upstream task ID proves acceptance, not a free failed execution.
-- Keep manual reconciliations and financial identities/snapshots unchanged.
WITH affected AS (
  UPDATE credit_execution_charges c
  SET state='uncertain', upstream_state='failed', consumed=NULL,
      reason='upstream_failure_billing_unknown', version=c.version+1, updated_at=now()
  FROM image_tasks t
  WHERE c.business_id='media:'||t.id AND t.source='image-generator'
    AND t.status='failed' AND t.upstream_task_id<>''
    AND c.mode='shadow' AND c.state='released' AND c.upstream_state='failed'
    AND NOT EXISTS (SELECT 1 FROM credit_execution_events e
                    WHERE e.charge_id=c.id AND e.event_key LIKE 'reconcile:%')
  RETURNING c.id,c.state,c.upstream_state,c.reason
)
INSERT INTO credit_execution_events(charge_id,event_key,state,upstream_state,reason,actor_id)
SELECT id,'accepted_failure_review:v1',state,upstream_state,reason,'' FROM affected;

-- +goose Down
-- Audit facts are immutable; a downgrade does not assert that a provider charged zero.
SELECT 1;
