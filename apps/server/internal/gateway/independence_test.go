package gateway_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/gateway"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
)

// Make retail storage unavailable even for reads. This also catches accidental
// joins hidden in a directory helper or an authorization check.
func TestGatewayWithoutRetailPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Skip("isolated TEST_DATABASE_URL required")
	}
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	tx := db.ORM.Begin()
	must(tx.Error)
	defer tx.Rollback()
	for _, name := range []string{"retail_listings", "model_price_books", "model_price_revisions",
		"credit_accounts", "credit_entries", "credit_execution_charges", "commerce_orders"} {
		must(tx.Exec("ALTER TABLE " + name + " RENAME TO isolated_" + name).Error)
	}
	directory, err := models.New(tx, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	must(err)
	svc := gateway.Service{Models: directory}
	enabled := true
	request := isolatedGateway(t, tx, directory)
	var conn models.Connection
	request("POST", "/connections", models.ConnectionInput{Name: "Independent", Provider: "openai-compatible",
		BaseURL: "https://upstream.example/v1", APIKey: "standalone-secret", Enabled: &enabled}, &conn)
	window, output, alias := 16384, 1024, "chat-demo"
	chat, err := directory.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, Enabled: &enabled,
		TemplateID: models.ChatTemplateID, Name: "Chat", UpstreamModel: &alias,
		ChatConfig: &models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
			ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
			AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default", IncludeUsage: true}})
	must(err)
	def, err := directory.ChannelDefinition(ctx, chat.ID)
	must(err)
	_, err = directory.PrepareChat(ctx, chat.ID, def.Revision)
	must(err)
	cost := gateway.ProcurementInput{TemplateRevision: def.Revision,
		Tiers: []gateway.ProcurementTier{{Action: "inference", Unit: "token", When: map[string]any{},
			Cost: gateway.SupplierRates{Currency: "USD", Input: "2", Output: "10"}}}}
	var first gateway.Procurement
	request("PUT", "/gateway/procurement/"+chat.ID, cost, &first)
	if _, err := svc.PublishProcurement(ctx, "operator", chat.ID, cost); !errors.Is(err, models.ErrConflict) {
		t.Fatal("stale update accepted", err)
	}
	cost.Version = first.Version
	cost.Tiers[0].Cost.Output = "12"
	second, err := svc.PublishProcurement(ctx, "operator", chat.ID, cost)
	must(err)
	pinned, err := gateway.PinnedProcurement(tx, first.ID, chat.ID)
	must(err)
	if pinned.Tiers[0].Cost.Output != "10" || second.Version != 2 {
		t.Fatal("historical cost changed")
	}
	draw, err := directory.SaveModel(ctx, "", models.ModelInput{Name: "Image", ConnectionID: conn.ID,
		Enabled: &enabled, TemplateID: "custom:image", CustomMedia: &models.CustomMedia{
			Protocol: "manifest", UpstreamModel: "draw-demo", Source: "fixture",
			PromptLimit: 1000, Parameters: []models.CustomMediaParameter{},
			Manifest: &models.Manifest{Version: 1, SubmitPath: "/draw", ModelField: "model",
				PromptField: "prompt", ResultPath: "data.0.url"}}})
	must(err)
	var catalog struct{ Items []gateway.GatewayItem }
	request("GET", "/connections", nil, nil)
	request("GET", "/models", nil, nil)
	request("GET", "/gateway/catalog", nil, &catalog)
	var foundChat, foundImage bool
	for _, row := range catalog.Items {
		switch row.Model.ID {
		case chat.ID:
			foundChat = row.Procurement != nil && row.Procurement.ID == second.ID
		case draw.ID:
			target, err := directory.PrepareMedia(ctx, draw.ID, row.Model.Revision, map[string]any{}, false)
			must(err)
			foundImage = target.UpstreamModel == "draw-demo" && row.Procurement == nil
		}
	}
	if !foundChat || !foundImage {
		t.Fatal("incomplete gateway catalog")
	}
}

func isolatedGateway(t *testing.T, tx *gorm.DB, directory *models.Directory) func(string, string, any, any) {
	t.Helper()
	const password = "Private gateway fixture 42!"
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	admin := auth.User{ID: "operator", Email: "operator@example.test", PasswordHash: hash, Role: "admin"}
	if err := tx.Create(&admin).Error; err != nil {
		t.Fatal(err)
	}
	accounts := auth.New(tx, "http://127.0.0.1:3094", nil)
	_, token, err := accounts.Login(t.Context(), admin.Email, password)
	if err != nil {
		t.Fatal(err)
	}
	r := gin.New()
	gatewayapi.RegisterDirectory(r, accounts, directory, directory)
	gatewayapi.Register(r, accounts, directory, nil)
	for path, want := range map[string]int{
		"/api/v1/admin/gateway/catalog": 401, "/api/v1/admin/models": 401,
		"/api/v1/models": 404, "/api/v1/admin/credits/prices": 404,
	} {
		out := httptest.NewRecorder()
		r.ServeHTTP(out, httptest.NewRequest("GET", path, nil))
		if out.Code != want {
			t.Fatalf("GET %s returned %d, want %d", path, out.Code, want)
		}
	}
	return func(method, path string, in, out any) {
		t.Helper()
		raw, err := json.Marshal(in)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "/api/v1/admin"+path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: transport.SessionCookie, Value: token})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		result := httptest.NewRecorder()
		r.ServeHTTP(result, req)
		if result.Code != 200 || strings.Contains(result.Body.String(), "standalone-secret") {
			t.Fatalf("unexpected gateway response to %s %s (%d)", method, path, result.Code)
		}
		if out != nil {
			if err := json.Unmarshal(result.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
	}
}
