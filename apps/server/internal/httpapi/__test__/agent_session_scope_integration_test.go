package httpapitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func TestAgentCanvasSessionIsolation(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	newID := func() string {
		var value [16]byte
		if _, err := rand.Read(value[:]); err != nil {
			t.Fatal(err)
		}
		value[6] = (value[6] & 15) | 64
		value[8] = (value[8] & 63) | 128
		return fmt.Sprintf("%x-%x-%x-%x-%x", value[:4], value[4:6], value[6:8], value[8:10], value[10:])
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	password := "Canvas scope fixture 123!"
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	user := "scope-test-" + newID()
	for _, id := range []string{user, user + "-other"} {
		account := auth.User{ID: id, Email: id + "@example.test", PasswordHash: hash, Role: "user"}
		if err = db.ORM.Create(&account).Error; err != nil {
			t.Fatal(err)
		}
	}
	accounts := auth.New(db.ORM, "http://127.0.0.1:3038", nil)
	_, token, err := accounts.Login(ctx, user+"@example.test", password)
	if err != nil {
		t.Fatal(err)
	}
	_, other, err := accounts.Login(ctx, user+"-other@example.test", password)
	if err != nil {
		t.Fatal(err)
	}
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	enabled := true
	connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{
		Name:     "Canvas scope fixture",
		Provider: "openai-compatible",
		BaseURL:  "https://api.deepseek.com/v1",
		APIKey:   "fixture-unused",
		Enabled:  &enabled,
	})
	if err != nil {
		t.Fatal(err)
	}
	window, output := 128000, 8192
	upstream := "deepseek-chat"
	config := models.ChatConfig{
		CompatibilityProfile:    "deepseek-chat-v1",
		MaxTokensField:          "max_tokens",
		IncludeUsage:            true,
		ContextWindow:           &window,
		MaxOutputTokens:         &output,
		CapabilitySource:        "fixture",
		AllowedReasoningEfforts: []string{},
		ReasoningEffort:         "provider-default",
	}
	model, err := modelService.SaveModel(ctx, "", models.ModelInput{
		ConnectionID:  connection.ID,
		TemplateID:    models.ChatTemplateID,
		Name:          "Canvas scope fixture",
		Enabled:       &enabled,
		UpstreamModel: &upstream,
		ChatConfig:    &config,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Create(&auth.User{
		ID: user + "-admin", Email: user + "-admin@example.test",
		PasswordHash: hash, Role: "admin"}).Error; err != nil {
		t.Fatal(err)
	}
	listFixture(t, &credits.Service{DB: db.ORM, Models: modelService}, user+"-admin", model.ID, 0)
	runtime, err := filepath.Abs("../../../../agent-runtime/dist/index.js")
	if err != nil {
		t.Fatal(err)
	}
	service, err := agent.New(db, modelService, "node", runtime, "")
	if err != nil {
		t.Fatal(err)
	}
	// Real queue insertion, without starting a worker or making provider requests.
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	service.Queue, err = jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	if err != nil {
		t.Fatal(err)
	}
	canvases := canvas.New(db.ORM)
	service.Media = &generation.Service{Canvases: canvases}
	a, b := newID(), newID()
	for _, cid := range []string{a, b} {
		if _, err = canvases.Create(ctx, user, cid, "Scope "+cid); err != nil {
			t.Fatal(err)
		}
	}
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, service)
	request := func(method, path string, body any, cookie string, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		router.ServeHTTP(response, req)
		if response.Code != want {
			t.Fatalf("%s %s: %d want %d: %s", method, path, response.Code, want, response.Body.String())
		}
		return response
	}
	newInput := func(cid string) agent.Input {
		input := agent.Input{RequestID: newID(), ModelID: model.ID, ModelRevision: "chat-v1:1", Text: "对话 " + cid}
		if cid != "" {
			input.MediaOptions = &agent.MediaOptions{
				PermissionMode: "manual",
				Context:        &canvas.AgentContext{CanvasID: cid},
			}
		}
		return input
	}
	accept := func(input agent.Input) agent.Run {
		t.Helper()
		var run agent.Run
		body := request("POST", "/api/v1/agent/runs", input, token, 202).Body.Bytes()
		if err := json.Unmarshal(body, &run); err != nil {
			t.Fatal(err)
		}
		return run
	}
	stop := func(run agent.Run, cid string) {
		t.Helper()
		suffix := ""
		if cid != "" {
			suffix = "?canvasId=" + cid
		}
		request("POST", "/api/v1/agent/runs/"+run.ID+"/stop"+suffix, map[string]any{}, token, 200)
	}
	inA := newInput(a)
	runA := accept(inA)
	if replay := accept(inA); replay.ID != runA.ID {
		t.Fatal("idempotent replay changed run")
	}
	stop(runA, a)
	runB := accept(newInput(b))
	stop(runB, b)
	standalone := accept(newInput(""))
	stop(standalone, "")
	for _, item := range []struct{ cid, sid string }{
		{a, runA.SessionID},
		{b, runB.SessionID},
		{"", standalone.SessionID},
	} {
		suffix := ""
		if item.cid != "" {
			suffix = "?canvasId=" + item.cid
		}
		var list struct {
			Sessions []agent.Session `json:"sessions"`
		}
		body := request("GET", "/api/v1/agent/sessions"+suffix, nil, token, 200).Body.Bytes()
		if err := json.Unmarshal(body, &list); err != nil {
			t.Fatal(err)
		}
		if len(list.Sessions) != 1 || list.Sessions[0].ID != item.sid {
			t.Fatalf("history leaked: %+v", list.Sessions)
		}
	}
	artifact := agent.Artifact{
		ID:        newID(),
		SessionID: runA.SessionID,
		RunID:     runA.ID,
		Title:     "A only",
		Content:   "private A",
	}
	if err = db.ORM.Create(&artifact).Error; err != nil {
		t.Fatal(err)
	}
	paths := []string{
		"sessions/" + runA.SessionID,
		"sessions/" + runA.SessionID + "/todos",
		"sessions/" + runA.SessionID + "/media",
		"sessions/" + runA.SessionID + "/canvas-operations",
		"runs/" + runA.ID,
		"runs/" + runA.ID + "/events",
		"requests/" + runA.RequestID,
		"artifacts/" + artifact.ID,
	}
	for _, path := range paths {
		request("GET", "/api/v1/agent/"+path+"?canvasId="+a, nil, token, 200)
		request("GET", "/api/v1/agent/"+path+"?canvasId="+b, nil, token, 404)
		request("GET", "/api/v1/agent/"+path, nil, token, 404)
		request("GET", "/api/v1/agent/"+path+"?canvasId="+a, nil, other, 404)
	}
	request("GET", "/api/v1/agent/sessions/"+runA.SessionID+"/stream?canvasId="+b, nil, token, 404)
	request("POST", "/api/v1/agent/runs/"+runA.ID+"/stop?canvasId="+b, map[string]any{}, token, 404)
	request("GET", "/api/v1/agent/sessions?canvasId="+a, nil, other, 404)
	request("GET", "/api/v1/agent/sessions?canvasId=invalid", nil, token, 400)
	for _, target := range []string{b, ""} {
		input := newInput(target)
		input.SessionID = runA.SessionID
		input.ExpectedRevision = 1
		request("POST", "/api/v1/agent/runs", input, token, 409)
		var count int64
		err = db.ORM.Model(&agent.Run{}).Where("request_id=?", input.RequestID).Count(&count).Error
		if err != nil || count != 0 {
			t.Fatal("rejection persisted run", count, err)
		}
	}
	input := newInput(a)
	input.SessionID = standalone.SessionID
	input.ExpectedRevision = 1
	request("POST", "/api/v1/agent/runs", input, token, 409)
	input = newInput(a)
	input.SessionID = runA.SessionID
	input.ExpectedRevision = 1
	continued := accept(input)
	if continued.SessionID != runA.SessionID || continued.Turn != 2 {
		t.Fatal("same canvas continuation failed")
	}
	stop(continued, a)
	var count int64
	err = db.ORM.Table("river_job").Where("args->>'runId'=?", continued.ID).Count(&count).Error
	if err != nil || count != 1 {
		t.Fatal("queue transaction", count, err)
	}
	if err = db.ORM.Model(&agent.Session{}).Where("id=?", runA.SessionID).Update("canvas_id", b).Error; err == nil {
		t.Fatal("database allowed rebinding")
	}
	if err = db.ORM.Model(&agent.Session{}).Where("id=?", runA.SessionID).Update("canvas_id", nil).Error; err == nil {
		t.Fatal("database allowed unbinding")
	}
	// Rejected requests do not advance the session or create any third turn.
	var session agent.Session
	err = db.ORM.First(&session, "id=?", runA.SessionID).Error
	if err != nil || session.Revision != 2 || session.CanvasID == nil || *session.CanvasID != a {
		t.Fatal("scope/revision changed", session, err)
	}

	legacy := agent.Session{ID: newID(), UserID: user, ModelID: model.ID, Title: "Mixed legacy", ScopeConflict: true}
	if err = db.ORM.Create(&legacy).Error; err != nil {
		t.Fatal(err)
	}
	legacyInput := newInput("")
	legacyInput.SessionID = legacy.ID
	request("POST", "/api/v1/agent/runs", legacyInput, token, 409)
	request("GET", "/api/v1/agent/sessions/"+legacy.ID, nil, token, 200)
	request("GET", "/api/v1/agent/sessions/"+legacy.ID+"?canvasId="+a, nil, token, 404)
	history := request("GET", "/api/v1/agent/sessions", nil, token, 200).Body.String()
	if strings.Contains(history, legacy.ID) {
		t.Fatal("mixed legacy history leaked into standalone list")
	}
	if os.Getenv("AGENT_SCOPE_UI") != "" {
		registerAgentScopeUI(t, router, db, accounts, modelService, service, canvases,
			user, password, a, b, runA.SessionID)
	}
}
