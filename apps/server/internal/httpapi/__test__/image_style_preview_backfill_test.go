package httpapitest

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

func testImagePreviewBackfill(t *testing.T, db *database.DB, originalID, modelID string) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	// Replay just the original SQL in a transaction-local schema. Existing
	// preview rows and irreversible wallet migrations stay untouched.
	tx := db.ORM.Begin()
	must(tx.Error)
	defer tx.Rollback()
	must(tx.Exec("CREATE SCHEMA preview_backfill_fixture").Error)
	must(tx.Exec("SET LOCAL search_path TO preview_backfill_fixture, public").Error)
	migration, err := os.ReadFile("../../database/migrations/00055_image_style_preview_tasks.sql")
	must(err)
	up, _, ok := strings.Cut(string(migration), "-- +goose Down")
	if !ok {
		t.Fatal("missing migration boundary")
	}
	raw, err := os.ReadFile("../../../../../docs/image-style-previews.json")
	must(err)
	var provenance struct {
		Previews []struct{ ID, TaskID, AssetID, StyleRevision string }
	}
	must(json.Unmarshal(raw, &provenance))
	var published models.Published
	must(tx.First(&published, "id=?", modelID).Error)
	archived := time.Now()
	published.ID, published.ArchivedAt = "e9a9999f-49db-41de-a4f7-d1a684ada42d", &archived
	must(tx.Create(&published).Error)
	var original generation.Task
	must(tx.First(&original, "id=?", originalID).Error)
	var originalAsset assets.Asset
	must(tx.First(&originalAsset, "task_id=?", originalID).Error)
	// This backfill fixture recreates the private version-54 snapshot, including its template.
	rawStyles, err := os.ReadFile("../../generation/image_styles.json")
	must(err)
	var styles []generation.ImageStyle
	must(json.Unmarshal(rawStyles, &styles))

	for index, entry := range provenance.Previews[:2] {
		task := original
		task.ID, task.RequestID = entry.TaskID, entry.TaskID
		task.ModelID, task.TemplateRevision = published.ID, "apimart-2026-10-26-v2"
		task.ParametersJSON, task.InputAssetsJSON = `{"ratio":"1:1","resolution":"1k"}`, `[]`
		task.BillingProtocol = 0
		for _, style := range styles {
			if style.ID == entry.ID {
				style.Revision = entry.StyleRevision
				data, err := json.Marshal(style)
				must(err)
				task.ImageStyleJSON = string(data)
			}
		}
		must(tx.Omit("ProductSetJSON", "ImageTemplateJSON").
			Clauses(clause.Returning{Columns: []clause.Column{{Name: "id"}}}).Create(&task).Error)
		asset := originalAsset
		asset.ID, asset.TaskID, asset.StorageKey = entry.AssetID, task.ID, "preview-backfill-"+entry.ID+".png"
		if index == 1 {
			asset.ID = "d3710000-0000-4000-8000-999999999999"
		}
		must(tx.Create(&asset).Error)
	}
	must(tx.Exec(up).Error)
	var classified []string
	must(tx.Table("image_style_preview_tasks").Pluck("task_id", &classified).Error)
	if len(classified) != 1 || classified[0] != provenance.Previews[0].TaskID {
		t.Fatalf("backfill did not match the exact task and asset pair: %v", classified)
	}
	// The normal styled task is untouched, even though it shares the same style recipe.
	var count int64
	must(tx.Model(&generation.Task{}).Where("id=?", originalID).Count(&count).Error)
	if count != 1 {
		t.Fatal("backfill deleted a user task")
	}
}
