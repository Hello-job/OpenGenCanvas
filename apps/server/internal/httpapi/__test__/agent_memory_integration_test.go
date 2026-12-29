package httpapitest

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
)

func testMemorySettingsAdmin(t *testing.T, db *database.DB, accounts *auth.Service, user, modelID, connectionID string, request func(string, string, any, string, bool, int) *httptest.ResponseRecorder) {
	t.Helper()
	const path = "/api/v1/admin/agent/memory"
	request("GET", path, nil, "", false, 401)
	request("GET", path, nil, user, false, 403)
	request("PUT", path, map[string]any{}, user, true, 403)
	password := "Memory admin fixture 123!"
	passwordHash, _ := auth.HashPassword(password)
	if e := db.ORM.Create(&auth.User{ID: "agent-test-memory-admin", Email: "agent-memory-admin@example.test", PasswordHash: passwordHash, Role: "admin"}).Error; e != nil {
		t.Fatal(e)
	}
	_, token, e := accounts.Login(context.Background(), "agent-memory-admin@example.test", password)
	if e != nil {
		t.Fatal(e)
	}
	var setting agent.MemorySetting
	w := request("GET", path, nil, token, false, 200)
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("memory configuration is cacheable")
	}
	if json.Unmarshal(w.Body.Bytes(), &setting) != nil {
		t.Fatal("invalid settings response")
	}
	setting.Enabled = true
	setting.ExtractionModelID = modelID
	setting.EmbeddingConnectionID = connectionID
	setting.EmbeddingModel = "fixture-embedding"
	setting.EmbeddingDimensions = 3
	request("PUT", path, setting, token, false, 403)
	stale := setting
	w = request("PUT", path, setting, token, true, 200)
	if strings.Contains(w.Body.String(), "fixture-key") || strings.Contains(w.Body.String(), "apiKey") {
		t.Fatal("secret exposed")
	}
	json.Unmarshal(w.Body.Bytes(), &setting)
	request("PUT", path, stale, token, true, 409)
	invalid := setting
	invalid.EmbeddingDimensions = 0
	request("PUT", path, invalid, token, true, 400)
	invalid = setting
	invalid.ExtractionModelID = connectionID
	request("PUT", path, invalid, token, true, 400)
	// Leave this fixture's subsequent agent flow at the default disabled state.
	setting.Enabled = false
	request("PUT", path, setting, token, true, 200)
}
