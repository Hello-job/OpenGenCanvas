package database

import (
	"context"
	"os"
	"testing"
)

func TestMicrocreditUpgrade(t *testing.T) {
	dsn := os.Getenv("MICRO_UPGRADE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires fresh dedicated database")
	}
	ctx := context.Background()
	db, err := Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var ok bool
	if err = db.SQL.QueryRowContext(ctx, `SELECT starts_with(current_database(),'opengencanvas_auth_test_')
AND NOT EXISTS(SELECT 1
FROM pg_tables WHERE schemaname=current_schema())`).Scan(&ok); err != nil || !ok {
		t.Fatal("requires isolated empty database", err)
	}
	p, err := migrationProvider(db.SQL)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.UpTo(ctx, 94); err != nil {
		t.Fatal(err)
	}
	if _, err = db.SQL.ExecContext(ctx, channel94Fixture); err != nil {
		t.Fatal(err)
	}
	if _, err = p.UpTo(ctx, 108); err != nil {
		t.Fatal(err)
	}
	_, err = db.SQL.ExecContext(ctx, `
 INSERT INTO credit_scopes(scope_id) VALUES ('personal:u') ON CONFLICT DO NOTHING;
 INSERT INTO credit_accounts(id,scope_id,available,reserved) VALUES ('personal:u|','personal:u',1234,567);
 INSERT INTO credit_operations(id,scope_id,actor_id,request_id,request_hash,kind,reason,version)
 VALUES(gen_random_uuid(),'personal:u','u','old','old','adjust','fixture',1);
 INSERT INTO credit_entries(operation_id,account_id,available_delta,reserved_delta)
 SELECT id,'personal:u|',1234,567 FROM credit_operations WHERE request_id='old';
 INSERT INTO credit_execution_charges(id,business_id,scope_id,actor_id,model_id,template_revision,
input_hash,kind,action,mode,pricing_status,state,amount,
price_snapshot,price_revision_id)
 SELECT gen_random_uuid(),'old','personal:u','u',model_id,'v','x','image','generation','shadow','quoted','reserved',567,
 '{"additionalSale":3,"price":{"rules":[{"rate":"123","reserve":"567",
"when":{"rate":2},
"items":[{"saleRate":"2","costRate":"3"}],
"tokens":{"input":"0.0123"},"cost":{"rate":"7"},
"gatewayQuotaPerUnit":9}]}}',id FROM model_price_revisions LIMIT 1;`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.UpTo(ctx, 109); err != nil {
		t.Fatal(err)
	}
	err = db.SQL.QueryRowContext(ctx, `SELECT available=1234000 AND reserved=567000 AND available_delta=available
AND reserved_delta=reserved AND amount=reserved
 AND price_snapshot @> '{"legacyMilli":true,"additionalSale":3000,"price":{"rules":[{"rate":"123000","reserve":"567000",
"when":{"rate":2},
"items":[{"saleRate":"2000","costRate":"3"}],
"tokens":{"input":"12.3"},"cost":{"rate":"7"},
"gatewayQuotaPerUnit":9}]}}'
 FROM credit_accounts CROSS JOIN credit_entries CROSS JOIN credit_execution_charges WHERE business_id='old'`).Scan(&ok)
	if err != nil || !ok {
		t.Fatal("migration changed value", err)
	}
	if _, err = db.SQL.ExecContext(ctx, "UPDATE credit_entries SET available_delta=1"); err == nil {
		t.Fatal("lost immutability")
	}
}
