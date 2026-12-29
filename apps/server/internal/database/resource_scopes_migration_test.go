package database

import (
	"context"
	"io/fs"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
)

func TestResourceScopesMigrationPreservesPersonalData(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	source, err := fs.Sub(migrations, "migrations")
	must(err)
	provider, err := goose.NewProvider(goose.DialectPostgres, db.SQL, source)
	must(err)
	_, err = provider.UpTo(ctx, 42)
	must(err)
	must(db.ORM.Exec(`
 INSERT INTO users(id,email,password_hash,role) VALUES('legacy-scope','legacy-scope@example.test','test-only-hash','user');
 INSERT INTO resource_scopes(id,kind,user_id) VALUES('personal:legacy-scope','personal','legacy-scope');
 INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('legacy-login-hash','legacy-scope',now()+interval '1 hour');
 INSERT INTO provider_connections(id,name,provider,base_url,encrypted_key) VALUES('43000000-0000-4000-8000-000000000001','Legacy','apimart','https://api.apimart.ai/v1',decode('010203','hex'));
 INSERT INTO published_models(id,connection_id,template_id,name) VALUES('43000000-0000-4000-8000-000000000002','43000000-0000-4000-8000-000000000001','apimart:seedream-4.5','Legacy');
 INSERT INTO canvases(id,owner_id,name,revision) VALUES('43000000-0000-4000-8000-000000000003','legacy-scope','旧个人画布',3);
 INSERT INTO image_tasks(id,user_id,request_id,request_hash,node_id,model_id,connection_id,model_name,template_revision,upstream_model,prompt,parameters,encrypted_runtime,canvas_id)
 VALUES('43000000-0000-4000-8000-000000000004','legacy-scope','43000000-0000-4000-8000-000000000005','legacy-task-hash','43000000-0000-4000-8000-000000000006','43000000-0000-4000-8000-000000000002','43000000-0000-4000-8000-000000000001','Legacy','legacy-revision','seedream-4.5','原始输入','{}',decode('040506','hex'),'43000000-0000-4000-8000-000000000003');
 INSERT INTO image_assets(id,task_id,user_id,storage_key,content_type,byte_size,width,height) VALUES('43000000-0000-4000-8000-000000000007','43000000-0000-4000-8000-000000000004','legacy-scope','legacy-image','image/png',128,32,32);
 INSERT INTO video_assets(id,user_id,storage_key,content_type,byte_size,width,height) VALUES('43000000-0000-4000-8000-000000000008','legacy-scope','legacy-video','video/mp4',128,32,32);
 INSERT INTO audio_assets(id,user_id,storage_backend,storage_key,content_type,byte_size,width,height) VALUES('43000000-0000-4000-8000-000000000009','legacy-scope','local','legacy-audio','audio/wav',128,0,0);
 INSERT INTO resource_reservations(task_id,user_id,byte_size) VALUES('43000000-0000-4000-8000-000000000004','legacy-scope',128);
 INSERT INTO canvas_edit_leases(canvas_id,session_id,generation,expires_at) VALUES('43000000-0000-4000-8000-000000000003','43000000-0000-4000-8000-000000000010',7,now()+interval '1 hour');
 INSERT INTO canvas_save_requests(canvas_id,request_id,request_hash,response) VALUES('43000000-0000-4000-8000-000000000003','43000000-0000-4000-8000-000000000011','legacy-save-hash','{"canvas":{"id":"43000000-0000-4000-8000-000000000003","name":"旧个人画布","revision":3}}');
 INSERT INTO agent_sessions(id,user_id,model_id) VALUES('43000000-0000-4000-8000-000000000012','legacy-scope','43000000-0000-4000-8000-000000000002');
 INSERT INTO agent_runs(id,session_id,user_id,request_id,input_hash,turn,model_id,model_revision,connection_id,encrypted_snapshot,status,phase,root_run_id)
 VALUES('43000000-0000-4000-8000-000000000013','43000000-0000-4000-8000-000000000012','legacy-scope','43000000-0000-4000-8000-000000000014','legacy-agent-hash',1,'43000000-0000-4000-8000-000000000002','legacy-model','43000000-0000-4000-8000-000000000001',decode('070809','hex'),'waiting_input','tool','43000000-0000-4000-8000-000000000013');
 `).Error)
	_, err = provider.Up(ctx)
	must(err)
	for _, table := range []string{"canvases", "image_tasks", "image_assets", "video_assets", "audio_assets", "resource_reservations"} {
		var n int64
		must(db.ORM.Table(table).Where("scope_id=?", "personal:legacy-scope").Count(&n).Error)
		if n != 1 {
			t.Fatalf("%s lost personal ownership", table)
		}
	}
	var unchanged bool
	must(db.ORM.Raw(`SELECT c.owner_id='legacy-scope' AND c.revision=3 AND t.user_id='legacy-scope' AND t.request_hash='legacy-task-hash' AND t.encrypted_runtime=decode('040506','hex') AND t.prompt='原始输入' FROM canvases c JOIN image_tasks t ON t.canvas_id=c.id`).Scan(&unchanged).Error)
	if !unchanged {
		t.Fatal("migration changed legacy identity, input or snapshot")
	}
	must(db.ORM.Raw(`SELECT session_id IS NULL AND generation=8 AND membership_version=0 AND user_id IS NULL FROM canvas_edit_leases`).Scan(&unchanged).Error)
	if !unchanged {
		t.Fatal("unbound lease was not invalidated monotonically")
	}
	must(db.ORM.Raw(`SELECT user_id='legacy-scope' AND request_hash='legacy-save-hash' AND response->'canvas'->>'scopeId'='personal:legacy-scope' AND response->'canvas'->>'canEdit'='true' AND response->'canvas'->>'revision'='3' FROM canvas_save_requests`).Scan(&unchanged).Error)
	if !unchanged {
		t.Fatal("save receipt identity changed")
	}
	var count int64
	must(db.ORM.Table("sessions").Where("token_hash='legacy-login-hash' AND user_id='legacy-scope'").Count(&count).Error)
	if count != 1 {
		t.Fatal("migration invalidated login")
	}
	must(db.ORM.Raw(`SELECT t.billing_protocol=0 AND c.mode='legacy_exempt' AND c.state='legacy_exempt' AND c.amount IS NULL AND c.quote_id IS NULL FROM image_tasks t JOIN credit_execution_charges c ON c.business_id='media:'||t.id`).Scan(&unchanged).Error)
	if !unchanged {
		t.Fatal("preexisting task was not explicitly exempted")
	}
	must(db.ORM.Raw(`SELECT r.billing_protocol=0 AND r.status='waiting_input' AND r.phase='tool' AND r.input_hash='legacy-agent-hash' AND r.encrypted_snapshot=decode('070809','hex') AND c.mode='legacy_exempt' AND c.amount IS NULL FROM agent_runs r JOIN credit_execution_charges c ON c.business_id='run:'||r.id`).Scan(&unchanged).Error)
	if !unchanged {
		t.Fatal("migration changed a durable wait or priced a legacy run")
	}

}
