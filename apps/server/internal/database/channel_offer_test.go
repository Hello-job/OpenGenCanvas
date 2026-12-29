package database

import (
	"context"
	"os"
	"testing"
)

func TestOfferCutover(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires an isolated empty database")
	}
	ctx := context.Background()
	db, err := Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var allowed bool
	if err = db.SQL.QueryRowContext(ctx, `SELECT starts_with(current_database(),'opengencanvas_auth_test_')
 AND NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname=current_schema())`).Scan(&allowed); err != nil || !allowed {
		t.Fatal("fresh isolated database required", err)
	}
	p, err := migrationProvider(db.SQL)
	if err != nil {
		t.Fatal(err)
	}
	upgrade := func(v int64) {
		t.Helper()
		if _, err = p.UpTo(ctx, v); err != nil {
			t.Fatal(err)
		}
	}
	exec := func(q string) {
		t.Helper()
		if _, err = db.SQL.ExecContext(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	upgrade(160)
	exec(`
 INSERT INTO users(id,email,password_hash) VALUES ('u','owner@example.org','fixture');
 INSERT INTO resource_scopes(id,kind,user_id) VALUES ('personal:u','personal','u') ON CONFLICT DO NOTHING;
 INSERT INTO credit_scopes(scope_id) VALUES ('personal:u') ON CONFLICT DO NOTHING;
 INSERT INTO credit_accounts(id,scope_id,available,reserved) VALUES ('personal:u|','personal:u',8800001,1199999);
 INSERT INTO credit_operations(id,scope_id,actor_id,request_id,request_hash,kind,reason,version)
 VALUES(gen_random_uuid(),'personal:u','u','paid','fixture','recharge','purchase',1),
 (gen_random_uuid(),'personal:u','u','held','fixture','reserve','pending',2);
 INSERT INTO credit_entries(operation_id,account_id,available_delta,reserved_delta)
 SELECT id,'personal:u|',10000000,0 FROM credit_operations WHERE request_id='paid';
 INSERT INTO credit_entries(operation_id,account_id,available_delta,reserved_delta)
 SELECT id,'personal:u|',-1199999,1199999 FROM credit_operations WHERE request_id='held';
 INSERT INTO commerce_settings(version,actor_id,policy) VALUES (1,'u','{}');
 INSERT INTO commerce_orders(id,request_id,actor_id,scope_id,version,channel,product_id,name,
 amount_fen,credits_minor,status,trade,paid_at,operation_id,expires_at)
 SELECT gen_random_uuid(),gen_random_uuid(),'u',scope_id,1,'alipay',gen_random_uuid(),'package',
 100,10000000,'paid','fixture',now(),id,now()+interval '1 hour'
 FROM credit_operations WHERE request_id='paid';
 INSERT INTO provider_connections(name,provider,base_url,encrypted_key,legacy_visibility_pending) VALUES
 ('ready','openai-compatible','https://example.org/v1','sealed',false),
 ('pending','openai-compatible','https://pending.example.org/v1','sealed',true),
 ('empty','openai-compatible','https://empty.example.org/v1','',false);
 INSERT INTO published_models(connection_id,template_id,name,direct_visible,enabled)
 SELECT id,'apimart:seedream-4.0','existing',true,true FROM provider_connections WHERE name='ready';
 INSERT INTO published_models(connection_id,template_id,name,enabled)
 SELECT id,'apimart:seedream-4.5','incomplete',false FROM provider_connections WHERE name='ready';
 INSERT INTO published_models(connection_id,template_id,name,direct_visible,enabled)
 SELECT id,'apimart:seedream-4.5','independent',false,false FROM provider_connections WHERE name='pending';
 INSERT INTO channel_cost_revisions(id,model_id,version,template_revision,tiers,created_by,inherited)
 SELECT gen_random_uuid(),id,1,'current','[]','u',name='existing' FROM published_models
 WHERE name IN ('existing','independent');
 INSERT INTO model_price_books(model_id,version) SELECT id,1 FROM published_models;
 INSERT INTO model_price_revisions(id,version,model_id,created_by,rules,template_revision)
 SELECT gen_random_uuid(),1,id,'u',
 CASE WHEN name IN ('existing','independent') THEN '[{"unit":"request","when":{},"rate":"2000000","action":"generation",
 "cost":{"rate":"0.012345678901","currency":"USD"}}]'::jsonb
 ELSE '[{"unit":"request","when":{},"rate":"2000000","action":"generation",
 "cost":{"rate":"0.01","currency":"USD"}},
 {"unit":"request","action":"generation","rate":"3000000"}]'::jsonb END,
 'current' FROM published_models;
 UPDATE model_price_books b SET revision_id=(SELECT id FROM model_price_revisions p WHERE p.model_id=b.model_id);
 INSERT INTO published_models(connection_id,template_id,name,upstream_model,chat_config,version)
 SELECT id,'openai-compatible:chat','writer','gpt-6.1-sol','{}',3 FROM provider_connections WHERE name='ready';
 UPDATE published_models SET version=9 WHERE name='writer';
 `)
	state := func() string {
		t.Helper()
		var s string
		err := db.SQL.QueryRowContext(ctx, `SELECT jsonb_build_array(
   (SELECT jsonb_agg(a ORDER BY id) FROM credit_accounts a),
   (SELECT jsonb_agg(a ORDER BY id) FROM credit_operations a),
   (SELECT jsonb_agg(a ORDER BY id) FROM credit_entries a),
   (SELECT jsonb_agg(a ORDER BY id) FROM commerce_orders a),
   (SELECT jsonb_agg(to_jsonb(a)-'direct_visible'-'gateway_model_id' ORDER BY id)`+
			` FROM published_models a WHERE name!='writer'),
   (SELECT jsonb_agg(a ORDER BY model_id) FROM model_price_books a),
   (SELECT jsonb_agg(a ORDER BY id) FROM model_price_revisions a)
  )::text`).Scan(&s)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	before := state()
	for range 2 {
		upgrade(161)
		if before != state() {
			t.Fatal("changed order, ledger, balance or published pricing")
		}
		var ok bool
		err = db.SQL.QueryRowContext(ctx, `SELECT
   (SELECT count(*) FROM channel_cutover_review)=2 AND
   (SELECT count(*) FROM channel_cost_revisions)=4 AND
   EXISTS(SELECT FROM channel_cost_revisions c JOIN published_models m ON m.id=c.model_id
      WHERE m.name='independent' AND c.version=1 AND c.tiers='[]'::jsonb AND NOT c.inherited) AND
   EXISTS(SELECT FROM published_models WHERE name='writer' AND version=9 AND chat_revision=3
      AND chat_config->>'allowScript'='true') AND
   EXISTS(SELECT FROM channel_cost_revisions c JOIN published_models m ON m.id=c.model_id
      WHERE m.name='incomplete' AND c.tiers='[]'::jsonb) AND
   EXISTS(SELECT FROM channel_cost_revisions c JOIN published_models m ON m.id=c.model_id
      WHERE m.name='existing' AND c.tiers#>>'{0,cost,rate}'='0.012345678901' AND c.version=2 AND NOT c.inherited) AND
   EXISTS(SELECT FROM channel_cost_review c JOIN published_models m ON m.id=c.model_id WHERE m.name='incomplete') AND
   (SELECT count(*) FROM provider_connections WHERE name IN ('pending','empty') AND NOT enabled AND version=2)=2 AND
   EXISTS(SELECT FROM provider_connections WHERE name='ready' AND enabled
   AND encrypted_key='sealed' AND version=1)`).Scan(&ok)
		if err != nil || !ok {
			t.Fatal("cutover review inconsistent", err)
		}
	}
	for range 2 {
		upgrade(162)
		if before != state() {
			t.Fatal("gateway cutover changed orders, balances, holds, ledger or pricing")
		}
		var ok bool
		if err = db.SQL.QueryRowContext(ctx, `SELECT
           (SELECT count(*) FROM retail_listings)=1 AND
           (SELECT count(*) FROM gateway_models)=4 AND
           EXISTS(SELECT FROM retail_listings l JOIN published_models m ON l.model_id=m.id
               WHERE l.enabled AND m.name='existing' AND m.gateway_model_id=m.id)`).Scan(&ok); err != nil || !ok {
			t.Fatal("gateway cutover inconsistent", err)
		}
	}
	if _, err = db.SQL.ExecContext(ctx, `UPDATE provider_connections SET enabled=true WHERE name='empty'`); err == nil {
		t.Fatal("credentialless channel enabled")
	}
}
