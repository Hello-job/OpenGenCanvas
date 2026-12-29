package httpapitest

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
	"opengencanvas.local/server/internal/database"
)

func TestChatConfigurationMigrationPreservesMedia(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	parent, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer parent.Close()
	schema := fmt.Sprintf("chat_migration_%d", time.Now().UnixNano())
	if err := parent.ORM.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	defer parent.ORM.Exec("DROP SCHEMA " + schema + " CASCADE")
	query := u.Query()
	query.Set("search_path", schema)
	u.RawQuery = query.Encode()
	db, err := database.Open(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, db.SQL, os.DirFS("../../database/migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(ctx, 6); err != nil {
		t.Fatal(err)
	}
	connectionID := "71981e0c-789d-4ef6-a11c-aa89bc9d5350"
	connection := map[string]any{"id": connectionID, "name": "Existing APIMart", "provider": "apimart", "base_url": "https://api.apimart.ai/v1", "encrypted_key": []byte{1, 2, 3}, "enabled": true, "version": 4}
	if err := db.ORM.Table("provider_connections").Create(connection).Error; err != nil {
		t.Fatal(err)
	}
	for i, template := range []string{"apimart:seedream-4.5", "apimart:seedance-1.5-pro"} {
		row := map[string]any{"connection_id": connectionID, "template_id": template, "name": template, "enabled": true, "version": 7 + i, "sort_order": i + 2, "parameter_overrides": "{}"}
		if i == 0 {
			row["parameter_overrides"] = `{"resolution":{"allowed":["4K"],"default":"4K"}}`
		}
		if err := db.ORM.Table("published_models").Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	readRows := func(table, columns string) []map[string]any {
		t.Helper()
		var rows []map[string]any
		if err := db.ORM.Table(table).Select(columns).Order("id").Find(&rows).Error; err != nil {
			t.Fatal(err)
		}
		return rows
	}
	mediaColumns := "id, connection_id, template_id, name, enabled, sort_order, version, parameter_overrides, created_at, updated_at"
	beforeMedia := readRows("published_models", mediaColumns)
	beforeConnections := readRows("provider_connections", "*")
	if _, err := provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(beforeMedia, readRows("published_models", mediaColumns)) || !reflect.DeepEqual(beforeConnections, readRows("provider_connections", "*")) {
		t.Fatal("migration changed existing media configuration")
	}
	var count int64
	if err := db.ORM.Table("published_models").Where("upstream_model IS NOT NULL OR chat_config IS NOT NULL").Count(&count).Error; err != nil || count != 0 {
		t.Fatal("media rows received chat fields")
	}
	if err := db.ORM.Table("published_models").Create(map[string]any{"connection_id": connectionID, "template_id": "apimart:seedream-4.5", "name": "Duplicate"}).Error; err == nil {
		t.Fatal("media uniqueness lost")
	}
}
