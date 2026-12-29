package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	"opengencanvas.local/server/internal/storefront"
)

func TestSkillPresentationsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	hash, _ := auth.HashPassword("Preview fixture password 123!")
	for _, role := range []string{"admin", "user"} {
		if e = db.ORM.Create(&auth.User{ID: "preview-test-" + role, Email: "preview-" + role + "@example.test", PasswordHash: hash, Role: role}).Error; e != nil {
			t.Fatal(e)
		}
	}
	defer func() {
		db.ORM.Where("updated_by LIKE ?", "preview-test-%").Delete(&skills.Presentation{})
		db.ORM.Exec("DELETE FROM canvas_nodes WHERE canvas_id IN (SELECT id FROM canvases WHERE owner_id LIKE 'preview-test-%')")
		db.ORM.Exec("DELETE FROM canvases WHERE owner_id LIKE 'preview-test-%'")
		db.ORM.Where("id LIKE ?", "preview-test-%").Delete(&auth.User{})
	}()
	accounts := auth.New(db.ORM, "http://127.0.0.1:3031", nil)
	_, admin, _ := accounts.Login(ctx, "preview-admin@example.test", "Preview fixture password 123!")
	_, user, _ := accounts.Login(ctx, "preview-user@example.test", "Preview fixture password 123!")
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32)))
	service, e := agent.New(db, modelService, "node", "", "")
	if e != nil {
		t.Fatal(e)
	}
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	agentapi.Register(router, accounts, service)
	request := func(method, path string, body any, token string, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if token != "" {
			r.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		if method != "GET" {
			r.Header.Set("Origin", accounts.PublicURL)
			r.Header.Set("X-OpenGenCanvas-Request", "1")
			r.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	const endpoint = "/api/v1/admin/agent/skills/brand-system-builder"
	request("GET", "/api/v1/agent/skills", nil, "", 401)
	request("GET", "/api/v1/admin/agent/skills", nil, user, 403)
	var catalog struct {
		Skills []skills.AdminSkill `json:"skills"`
	}
	json.Unmarshal(request("GET", "/api/v1/admin/agent/skills", nil, admin, 200).Body.Bytes(), &catalog)
	var original skills.AdminSkill
	for _, skill := range catalog.Skills {
		if skill.ID == "brand-system-builder" {
			original = skill
		}
	}
	if original.Version != 0 || original.Category != "packaging" || len(original.Styles) != 6 {
		t.Fatal("missing built-in cover/defaults")
	}
	in := skills.Presentation{Description: "品牌预览配置验收",
		CoverURL: "https://cdn.example.test/commerce.png", Category: "packaging", Featured: true}
	request("PUT", endpoint, in, user, 403)
	request("PUT", endpoint, map[string]any{"description": in.Description, "category": "ecommerce"}, admin, 400)
	store := skills.PresentationService{DB: db.ORM}
	if _, e = store.Update(ctx, "preview-test-user", "brand-system-builder", in); !errors.Is(e, auth.ErrForbidden) {
		t.Fatalf("service permission: %v", e)
	}
	for _, invalid := range []string{"javascript:alert(1)", "data:image/png;base64,x", "http://example.test/a.png", "https://user:secret@example.test/a.png", "//example.test/a.png", "/skill-covers/../secret", "https://example.test/a.png?token=secret"} {
		bad := in
		bad.CoverURL = invalid
		request("PUT", endpoint, bad, admin, 400)
	}
	bad := in
	bad.Category = "unknown"
	request("PUT", endpoint, bad, admin, 400)
	bad = in
	bad.Description = strings.Repeat("字", 1001)
	request("PUT", endpoint, bad, admin, 400)
	var saved skills.AdminSkill
	json.Unmarshal(request("PUT", endpoint, in, admin, 200).Body.Bytes(), &saved)
	if saved.Version != 1 || saved.Description != in.Description || saved.Revision != original.Revision {
		t.Fatal("presentation changed execution revision or did not persist")
	}
	request("PUT", endpoint, in, admin, 409)
	public := request("GET", "/api/v1/agent/skills", nil, user, 200).Body.String()
	if !strings.Contains(public, in.Description) || !strings.Contains(public, in.CoverURL) || strings.Contains(public, `"version"`) || strings.Contains(public, "updatedBy") {
		t.Fatal("public presentation contract")
	}
	var persisted skills.Presentation
	e = db.ORM.First(&persisted, "skill_id = ?", "brand-system-builder").Error
	if e != nil || persisted.Version != 1 || persisted.Category != "packaging" {
		t.Fatalf("read persistence: %v", e)
	}
	// A failed update must not partially change either metadata or the version.
	bad = in
	bad.Version = 1
	bad.Description = ""
	request("PUT", endpoint, bad, admin, 400)
	db.ORM.First(&persisted, "skill_id = ?", "brand-system-builder")
	if persisted.Description != in.Description || (persisted.Version != 1 || persisted.Category != "packaging") {
		t.Fatal("failed update changed saved record")
	}
	in.Version, in.CoverURL, in.Featured = 1, "", false
	json.Unmarshal(request("PUT", endpoint, in, admin, 200).Body.Bytes(), &saved)
	if saved.Version != 2 || saved.CoverURL != "" || saved.Featured {
		t.Fatal("explicit clearing was not saved")
	}
	// Both series are editable through the same authenticated presentation API.
	ip := skills.Presentation{Category: "ip", Description: "品牌 IP 全套设计"}
	request("PUT", "/api/v1/admin/agent/skills/brand-ip-suite", ip, admin, 200)
	var published struct {
		Skills []skills.DisplaySkill `json:"skills"`
	}
	if err := json.Unmarshal(
		request("GET", "/api/v1/agent/skills", nil, user, 200).Body.Bytes(),
		&published,
	); err != nil {
		t.Fatal(err)
	}
	categories := map[string]string{}
	for _, skill := range published.Skills {
		categories[skill.ID] = skill.Category
	}
	if categories["brand-ip-suite"] != "ip" || categories["packaging-workflow"] != "packaging" {
		t.Fatal("missing public skill series")
	}
	// Restore the shipped brand metadata for the optional browser fixture.
	in.Version, in.CoverURL, in.Description, in.Featured = 2, original.CoverURL, original.Description, true
	request("PUT", endpoint, in, admin, 200)
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		canvases := canvas.New(db.ORM)
		canvasapi.Register(router, accounts, canvases)
		if _, e = canvases.Create(ctx, "preview-test-admin", "a6e00000-0000-4000-8000-000000000024", "技能预览验收"); e != nil {
			t.Fatal(e)
		}
		serveAgentUIFixture(t, router)
	}
}
