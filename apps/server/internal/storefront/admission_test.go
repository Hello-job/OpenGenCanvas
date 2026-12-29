package storefront

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
)

func TestMixedChatAdmission(t *testing.T) {
	c := routeCatalog{channels: map[string]models.PricingDefinition{}, prices: map[string]routeTariff{}}
	m := LogicalModel{ID: "logical", Name: "Chat", Enabled: true, PricePolicy: "channel", Version: 1}
	byID := map[string]models.ChatModel{}
	for i, id := range []string{"text", "vision", "native"} {
		cfg := &models.ChatConfig{CompatibilityProfile: "generic-chat-v1", AllowedReasoningEfforts: []string{"low"}}
		if i > 0 {
			cfg.AllowedReasoningEfforts = []string{"high"}
		}
		if i == 2 {
			cfg.CompatibilityProfile = "gemini-native-v1"
		}
		d := models.PricingDefinition{PublicModel: models.PublicModel{ID: id,
			Kind: "chat", Revision: "r", CanGenerate: true,
			MaxImages: i, MaxVideos: i / 2}, Chat: cfg, UpstreamModel: "gemini-2.5-pro"}
		c.channels[id] = d
		c.prices[id] = routeTariff{ID: id, TemplateRevision: "r",
			Rules: json.RawMessage(`[{"action":"inference","when":{}}]`)}
		m.Routes = append(m.Routes, LogicalRoute{ChannelModelID: id, Enabled: true, Priority: 3 - i, Weight: 1})
		if i < 2 {
			byID[id] = models.ChatModel{ID: id, SupportsImages: i > 0, MaxImages: i,
				AllowedReasoningEfforts: cfg.AllowedReasoningEfforts}
		}
	}
	if err := m.prepare(c); err != nil {
		t.Fatal(err)
	}
	model, ok := m.chatCapabilities(c, byID, "inference")
	if !ok || !model.SupportsImages || model.MaxImages != 1 || len(model.AllowedReasoningEfforts) != 2 {
		t.Fatal(model)
	}
	for _, test := range []struct {
		in       models.RouteIntent
		want     string
		eligible int
	}{
		{models.RouteIntent{ChatScope: "agent"}, "text", 2},
		{models.RouteIntent{Images: 1, ChatScope: "agent"}, "vision", 1},
		{models.RouteIntent{ReasoningEffort: "high", ChatScope: "agent"}, "vision", 1},
		{models.RouteIntent{NativeVideo: true, Videos: 1}, "native", 1},
		{models.RouteIntent{VideoReverseFrames: -1}, "native", 1},
		{models.RouteIntent{Images: 1, ReasoningEffort: "low"}, "", 0},
	} {
		selected, n := "", 0
		for _, d := range m.decisions(c, test.in) {
			if d.Eligible {
				n++
			}
			if d.Selected {
				selected = d.ChannelModelID
			}
		}
		if selected != test.want || n != test.eligible {
			t.Fatalf("%+v: %s/%d", test.in, selected, n)
		}
	}
}

func TestChannelAdmissionPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Skip("isolated TEST_DATABASE_URL required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	tx := db.ORM.Begin()
	defer tx.Rollback()
	svc, err := New(tx, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	if err != nil {
		t.Fatal(err)
	}
	enabled := true
	conn, err := svc.SaveConnection(ctx, "", models.ConnectionInput{Name: "Channel", Provider: "openai-compatible",
		BaseURL: "https://provider.example/v1", APIKey: "never-export", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	manifest := &models.Manifest{Version: 1, SubmitPath: "/draw",
		ModelField: "engine", PromptField: "input", ResultPath: "output.0.url"}
	media := &models.CustomMedia{Protocol: "manifest", Manifest: manifest,
		Source: "fixture", PromptLimit: 1000, UpstreamModel: "default",
		Parameters: []models.CustomMediaParameter{{Key: "quality", Target: "quality",
			Label: "Quality", Values: []any{"1K", "4K"}, Default: "1K"}}}
	variants := models.UpstreamVariants{{When: map[string]any{"quality": "4K"}, UpstreamModel: "actual-4k"}}
	row, err := svc.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID,
		TemplateID: "custom:image", Enabled: &enabled,
		CustomMedia: media, UpstreamVariants: &variants})
	if err != nil {
		t.Fatal(err)
	}
	d, err := svc.GatewayDefinitions(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var rev string
	for _, item := range d {
		if item.ID == row.ID {
			rev = item.Revision
		}
	}
	for quality, want := range map[string]string{"1K": "default", "4K": "actual-4k"} {
		params := map[string]any{"quality": quality}
		ex, err := svc.PrepareMedia(ctx, row.ID, rev, params, false)
		if err != nil || ex.UpstreamModel != want {
			t.Fatal(err, quality)
		}
	}
	if _, err := svc.ResolveMediaIntent(ctx, row.ID, rev,
		models.RouteIntent{Parameters: map[string]any{"quality": "1K"}}, false); !errors.Is(err, models.ErrNotFound) {
		t.Fatal("unlisted gateway model admitted", err)
	}
	logical := LogicalInput{Name: "Automatic", PricePolicy: "channel",
		Routes: []LogicalRoute{{ChannelModelID: row.ID, Enabled: true, Weight: 1}}}
	first, err := svc.SaveLogical(ctx, "", logical)
	if err != nil {
		t.Fatal(err)
	}
	unified, err := svc.SaveLogical(ctx, "", LogicalInput{Name: "Unified", PricePolicy: "unified",
		Routes: logical.Routes})
	if err != nil {
		t.Fatal(err)
	}
	for quality, want := range map[string]string{"1K": "default", "4K": "actual-4k"} {
		intent := models.RouteIntent{Parameters: map[string]any{"quality": quality}}
		costs, e := svc.ProcurementCandidates(ctx, unified.ID, unified.Model.Revision, intent)
		if e != nil || len(costs) != 1 || costs[0].UpstreamModel != want {
			t.Fatal("wrong procurement variant", quality, e)
		}
		rows, e := svc.SimulateVersion(ctx, first.ID, intent, first.Version)
		if e != nil || len(rows) != 1 || rows[0].UpstreamModel != want || rows[0].Definition.UpstreamModel != want {
			t.Fatal("simulation did not price the selected variant", quality, e)
		}
	}
	logical.Version = first.Version
	logical.Name = "Renamed"
	if _, err := svc.SaveLogical(ctx, first.ID, logical); err != nil {
		t.Fatal(err)
	}
	var previous LogicalModel
	if err := tx.First(&previous, "model_id=? AND version=?", first.ID, first.Version).Error; err != nil ||
		previous.Name != first.Name {
		t.Fatal("previous revision changed", err)
	}
	bundle, err := svc.ExportChannel(ctx, conn.ID)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(bundle)
	if strings.Contains(string(raw), "never-export") {
		t.Fatal("credential leaked")
	}
	input := TransferInput{Bundle: bundle, SourceID: conn.ID, SourceHash: bundle.Hash()}
	input.Bundle.Name = "Copy"
	plan, err := svc.TransferChannel(ctx, input, nil)
	if err != nil || len(plan.Added) != 1 || plan.CreatedID != "" {
		t.Fatal(err, plan)
	}
	input.Preview, input.APIKey = plan.Preview, "new-key"
	saved, err := svc.TransferChannel(ctx, input, nil)
	if err != nil || saved.CreatedID == "" {
		t.Fatal(err)
	}
	var copied models.Published
	if err := tx.First(&copied, "connection_id=?", saved.CreatedID).Error; err != nil || copied.Enabled ||
		copied.CustomMedia.Manifest == nil || len(copied.UpstreamVariants) != 1 {
		t.Fatal("copy", err)
	}
	var count int64
	if err := tx.Model(&models.Connection{}).Where("id=? AND enabled=false", saved.CreatedID).
		Count(&count).Error; err != nil || count != 1 {
		t.Fatal(count, err)
	}
	input.Bundle.Models = append(input.Bundle.Models, input.Bundle.Models[0])
	input.Preview = ""
	if _, err := svc.TransferChannel(ctx, input, nil); err == nil {
		t.Fatal("partial import")
	}
	empty := models.UpstreamVariants{}
	if _, err := svc.SaveModel(ctx, row.ID, models.ModelInput{ConnectionID: conn.ID,
		TemplateID: row.TemplateID, Version: row.Version,
		Enabled: &enabled, UpstreamVariants: &empty}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ResolveMediaIntent(ctx, row.ID, rev, models.RouteIntent{},
		false); !errors.Is(err, models.ErrConflict) {
		t.Fatal("stale revision", err)
	}
	if _, err := svc.TransferChannel(ctx, input, nil); !errors.Is(err, models.ErrConflict) {
		t.Fatal("stale copy", err)
	}
}
