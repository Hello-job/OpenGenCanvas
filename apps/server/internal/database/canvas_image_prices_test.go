package database

import (
	"context"
	"os"
	"testing"
)

func TestCanvasImagePriceUpgrade(t *testing.T) {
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
	if err = db.SQL.QueryRowContext(ctx, `SELECT starts_with(current_database(),'openmera_auth_test_')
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

	upgrade(165)
	exec(`
      INSERT INTO provider_connections(name,provider,base_url,encrypted_key)
      VALUES ('image','openai-compatible','https://example.org/v1','fixture');
      INSERT INTO published_models(connection_id,template_id,name,enabled)
      SELECT id,'openai-compatible:gpt-image-2.6-'||variant,variant,variant='flare'
      FROM provider_connections CROSS JOIN (VALUES('flare'),('sunburst')) v(variant);
      INSERT INTO model_price_books(model_id,version) SELECT id,1 FROM published_models;
      INSERT INTO model_price_revisions(id,model_id,version,template_revision,rules,created_by)
      SELECT gen_random_uuid(),id,1,CASE name WHEN 'flare' THEN 'openai-images-flare-v5'
        ELSE 'vendor-custom' END, '[{"action":"generation","unit":"request","rate":"1234567"}]',
        'fixture' FROM published_models;
      UPDATE model_price_books AS b SET revision_id=r.id FROM model_price_revisions r WHERE b.model_id=r.model_id;
      INSERT INTO channel_cost_revisions(id,model_id,version,template_revision,tiers,created_by,inherited)
      SELECT gen_random_uuid(),id,1,CASE name WHEN 'flare' THEN 'openai-images-flare-v5'
        ELSE 'openai-images-sunburst-v1' END,
        CASE name WHEN 'flare' THEN '[{"rate":"1.250"}]'::jsonb ELSE '[]'::jsonb END,
      'fixture',name='sunburst' FROM published_models;`)
	upgrade(166)
	var ok bool
	err = db.SQL.QueryRowContext(ctx, `
      SELECT (SELECT count(*) FROM model_price_revisions)=3 AND
        (SELECT count(*) FROM channel_cost_revisions)=4 AND
        NOT EXISTS (SELECT FROM retail_listings WHERE enabled) AND
        (SELECT count(*) FROM model_price_books b
          JOIN published_models m ON m.id=b.model_id
          JOIN model_price_revisions old ON old.model_id=m.id AND old.version=1
          JOIN model_price_revisions r ON r.id=b.revision_id AND r.version=b.version
          JOIN channel_cost_revisions prior ON prior.model_id=m.id AND prior.version=1
          JOIN channel_cost_revisions cost ON cost.model_id=m.id AND cost.version=2
          WHERE r.rules=old.rules AND cost.tiers=prior.tiers AND cost.inherited=prior.inherited
           AND ((m.name='flare' AND m.enabled AND b.version=2 AND r.template_revision='openai-images-flare-v6'
              AND cost.template_revision=r.template_revision AND old.template_revision='openai-images-flare-v5')
           OR (m.name='sunburst' AND NOT m.enabled AND b.version=1 AND r.template_revision='vendor-custom'
              AND cost.template_revision='openai-images-sunburst-v2')))=2`).Scan(&ok)
	if err != nil || !ok {
		t.Fatal("price history, costs or availability changed unexpectedly", err)
	}
}
