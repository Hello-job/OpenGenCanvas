package database

import (
	"context"
	"os"
	"strings"
	"testing"
)

// Use a fresh disposable database because this exercise changes the Goose version.
func TestChannelUpgradeFrom94(t *testing.T) {
	dsn := os.Getenv("CHANNEL_UPGRADE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires an empty dedicated CHANNEL_UPGRADE_TEST_DATABASE_URL")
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
		t.Fatal("requires a fresh isolated test database", err)
	}
	provider, err := migrationProvider(db.SQL)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = provider.UpTo(ctx, 94); err != nil {
		t.Fatal(err)
	}
	if _, err = db.SQL.ExecContext(ctx, channel94Fixture); err != nil {
		t.Fatal(err)
	}
	script, err := os.ReadFile("../../../../scripts/model-channel-preflight.sql")
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.Listener.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	results, err := conn.Conn().PgConn().Exec(ctx, string(script)).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, res := range results {
		for _, row := range res.Rows {
			for _, field := range row {
				if strings.Contains(string(field), "private-fixture") {
					t.Fatal("private field returned")
				}
			}
			count++
		}
	}
	if count != 5 {
		t.Fatalf("preflight returned %d rows", count)
	}
	for pass := 0; pass < 2; pass++ {
		if _, err = provider.UpTo(ctx, 104); err != nil {
			t.Fatal(err)
		}
		var ok bool
		err = db.SQL.QueryRowContext(ctx, `SELECT m.direct_visible AND c.new_api_receipts
 AND c.legacy_visibility_pending AND chat.chat_revision=7
 AND t.synchronous AND t.new_api_receipts AND t.route_attempt=1 AND t.status='queued'
 AND t.encrypted_runtime='private-fixture'::bytea AND r.encrypted_snapshot='private-fixture'::bytea
 AND st.receipt_connection_id=c.id AND p.version=1 AND b.revision_id=p.id
 FROM published_models m JOIN provider_connections c ON c.id=m.connection_id
 JOIN model_price_books b ON b.model_id=m.id JOIN model_price_revisions p ON p.model_id=m.id
 JOIN image_tasks t ON t.model_id=m.id JOIN agent_runs r ON r.connection_id=c.id
 JOIN agent_steps st ON st.run_id=r.id JOIN published_models chat ON chat.id=r.model_id`).Scan(&ok)
		if err != nil || !ok {
			t.Fatal("lost historical mapping", err)
		}
		if pass == 0 {
			if _, err = provider.DownTo(ctx, 94); err != nil {
				t.Fatal(err)
			}
		}
	}
}

const channel94Fixture = `
INSERT INTO users(id,email,password_hash) VALUES ('u','private-fixture@example.org','private-fixture');
INSERT INTO resource_scopes(id,kind,user_id) VALUES ('personal:u','personal','u') ON CONFLICT DO NOTHING;
INSERT INTO provider_connections(id,name,provider,base_url,encrypted_key)
 VALUES ('75202a4d-b91c-41fd-91a9-03edd729a502','private-fixture','openai-compatible','http://new-api:3000/v1','');
INSERT INTO published_models(id,name,connection_id,template_id)
 SELECT gen_random_uuid(),'private-fixture',id,'new-api:gemini-2.5-flash-image' FROM provider_connections;
INSERT INTO model_price_books(model_id,version) SELECT id,1 FROM published_models;
INSERT INTO model_price_revisions(id,version,model_id,created_by,rules,template_revision)
 SELECT gen_random_uuid(),1,id,'private-fixture','[{"settlement":"new_api_quota"}]','legacy' FROM published_models;
UPDATE model_price_books SET revision_id=(SELECT id FROM model_price_revisions);
INSERT INTO image_tasks(id,user_id,request_id,request_hash,node_id,model_id,connection_id,model_name,
 template_revision,upstream_model,prompt,parameters,encrypted_runtime,scope_id,status)
 SELECT gen_random_uuid(),'u',gen_random_uuid(),'hash',gen_random_uuid(),id,connection_id,'private-fixture',
 'legacy','private-fixture','private-fixture','{}','private-fixture','personal:u','queued' FROM published_models;
INSERT INTO published_models(id,name,connection_id,template_id,upstream_model,chat_config,version)
 SELECT gen_random_uuid(),'private-fixture',id,'openai-compatible:chat','private-fixture','{}',7
 FROM provider_connections;
INSERT INTO agent_sessions(id,user_id,model_id)
 SELECT gen_random_uuid(),'u',id FROM published_models WHERE chat_config IS NOT NULL;
INSERT INTO credit_execution_charges(id,business_id,scope_id,actor_id,model_id,template_revision,
 input_hash,kind,action,mode,pricing_status,state,price_revision_id,amount)
 SELECT gen_random_uuid(),'private-fixture','personal:u','u',model_id::text,'legacy','hash',
 'image','generation','shadow','quoted','reserved',revision_id,1000 FROM model_price_books;
INSERT INTO agent_runs(id,root_run_id,session_id,user_id,request_id,input_hash,turn,model_id,
 model_revision,connection_id,encrypted_snapshot,status)
 SELECT s.id,s.id,s.id,'u',gen_random_uuid(),'hash',1,m.id,'legacy',m.connection_id,'private-fixture','running'
 FROM agent_sessions s JOIN published_models m ON m.id=s.model_id;
INSERT INTO agent_steps(run_id,kind,call_id,input_hash,status,gateway_request_id)
 SELECT id,'model','1','hash','received','private-fixture' FROM agent_runs;
`
