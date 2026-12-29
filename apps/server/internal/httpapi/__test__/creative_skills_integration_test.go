package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

func TestCreativeSkillsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test database required")
	}
	ctx := context.Background()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e := database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	hashed, _ := auth.HashPassword("Skill fixture password 123!")
	for _, suffix := range []string{"user", "other"} {
		if e := db.ORM.Create(&auth.User{ID: "skill-test-" + suffix,
			Email:        "skill-" + suffix + "@example.test",
			PasswordHash: hashed,
			Role:         "user"}).Error; e != nil {
			t.Fatal(e)
		}
	}
	if e := db.ORM.Create(&auth.User{ID: "skill-test-admin",
		Email:        "skill-admin@example.test",
		PasswordHash: hashed,
		Role:         "admin"}).Error; e != nil {
		t.Fatal(e)
	}
	policies := &platform.Service{DB: db.ORM}
	policy, e := policies.Get(ctx)
	if e != nil {
		t.Fatal(e)
	}
	originalPolicy := policy
	// The catalog acceptance loop intentionally exceeds the production default of 60 creates/minute.
	policy.Policy.Request.TaskCreatePerMinute = 1000
	if _, e = policies.Update(ctx, "skill-test-admin", policy); e != nil {
		t.Fatal(e)
	}
	defer func() {
		db.ORM.Exec("DELETE FROM agent_events WHERE run_id IN (SELECT id FROM agent_runs WHERE " +
			"user_id LIKE 'skill-test-%')")
		db.ORM.Exec("DELETE FROM agent_artifacts WHERE session_id IN (SELECT id FROM agent_sessions " +
			"WHERE user_id LIKE 'skill-test-%')")
		db.ORM.Exec("DELETE FROM agent_steps WHERE run_id IN (SELECT id FROM agent_runs WHERE " +
			"user_id LIKE 'skill-test-%')")
		db.ORM.Exec("DELETE FROM agent_messages WHERE run_id IN (SELECT id FROM agent_runs WHERE " +
			"user_id LIKE 'skill-test-%')")
		db.ORM.Exec("DELETE FROM agent_runs WHERE user_id LIKE 'skill-test-%'")
		db.ORM.Exec("DELETE FROM agent_sessions WHERE user_id LIKE 'skill-test-%'")
		originalValue, _ := json.Marshal(originalPolicy.Policy)
		db.ORM.Exec("UPDATE platform_settings SET value = ?::jsonb, version = ?, updated_by = NULL "+
			"WHERE key = 'runtime_policy'", string(originalValue), originalPolicy.Version)
		db.ORM.Exec("DELETE FROM platform_setting_audits WHERE actor_id = 'skill-test-admin'")
		db.ORM.Exec("DELETE FROM platform_rate_limits WHERE key LIKE 'skill-test-%'")
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'skill-test-%'")
		db.ORM.Exec("DELETE FROM published_models WHERE connection_id IN (SELECT id FROM " +
			"provider_connections WHERE name = 'Skill fixture')")
		db.ORM.Exec("DELETE FROM provider_connections WHERE name = 'Skill fixture'")
	}()
	accounts := auth.New(db.ORM, "http://127.0.0.1:3031", nil)
	_, token, _ := accounts.Login(ctx, "skill-user@example.test", "Skill fixture password 123!")
	_, other, _ := accounts.Login(ctx, "skill-other@example.test", "Skill fixture password 123!")
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	enabled := true
	connection,
		e := modelService.SaveConnection(ctx,
		"",
		models.ConnectionInput{Name: "Skill fixture",
			Provider: "openai-compatible",
			BaseURL:  "https://skills.example.com/v1",
			APIKey:   "skill-fixture-private",
			Enabled:  &enabled})
	if e != nil {
		t.Fatal(e)
	}
	upstream := "creative-fixture"
	window, maxOutput := 128000, 8192
	config := models.ChatConfig{CompatibilityProfile: "openai-chat-v1",
		MaxTokensField:          "max_tokens",
		ContextWindow:           &window,
		MaxOutputTokens:         &maxOutput,
		CapabilitySource:        "isolated fixture",
		AllowedReasoningEfforts: []string{},
		ReasoningEffort:         "provider-default"}
	model,
		e := modelService.SaveModel(ctx,
		"",
		models.ModelInput{ConnectionID: connection.ID,
			TemplateID:    models.ChatTemplateID,
			Name:          "创作测试模型",
			Enabled:       &enabled,
			UpstreamModel: &upstream,
			ChatConfig:    &config})
	if e != nil {
		t.Fatal(e)
	}
	runtimePath, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, e := agent.New(db, modelService, "node", runtimePath, "")
	if e != nil {
		t.Fatal(e)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, e := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	if e != nil {
		t.Fatal(e)
	}
	service.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, service)
	var posts atomic.Int32
	var frozenSeen atomic.Bool
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		body, _ := io.ReadAll(req.Body)
		var request struct {
			Messages []struct {
				Role    string          `json:"role"`
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
		}
		if json.Unmarshal(body, &request) != nil {
			return nil, errors.New("invalid fixture request")
		}
		system, text := "", ""
		for _, m := range request.Messages {
			if m.Role == "system" || m.Role == "developer" {
				json.Unmarshal(m.Content, &system)
			}
			if m.Role == "user" {
				json.Unmarshal(m.Content, &text)
			}
		}
		if !strings.Contains(system, "OpenGenCanvas 创作执行合同") &&
			!strings.Contains(system, "OpenGenCanvas's creative assistant") {
			return nil, errors.New("skill instructions missing")
		}
		if strings.Contains(system, "frozen-skill-marker") {
			frozenSeen.Store(true)
		}
		if strings.Contains(text, "模拟结果未知") {
			return nil, errors.New("fixture lost response")
		}
		if strings.Contains(text, "模拟慢速") {
			select {
			case <-time.After(3 * time.Second):
			case <-req.Context().Done():
				return nil, req.Context().Err()
			}
		}
		selectedName := ""
		for _, skill := range skills.Catalog() {
			if strings.Contains(system, "# "+skill.Name+"\n") {
				selectedName = skill.Name
			}
		}
		delta := map[string]any{"content": "草稿已保存，可查看或继续修改。"}
		finish := "stop"
		if request.Messages[len(request.Messages)-1].Role != "tool" {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0,
				"id": fmt.Sprintf("save_%d",
					posts.Load()),
				"type": "function",
				"function": map[string]any{"name": "save_creative_draft",
					"arguments": mustJSON(map[string]string{"title": selectedName + "草稿",
						"content": "# " + selectedName + "\n\n" + text + "\n\n这是一份模拟上游的验收草稿，用于验证保存和恢复。"})}}}}
			finish = "tool_calls"
		}
		sse := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n",
			mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0,
				"delta":         delta,
				"finish_reason": nil}}}),
			mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0,
				"delta":         map[string]any{},
				"finish_reason": finish}}}))
		return &http.Response{StatusCode: 200,
				Header: http.Header{"Content-Type": []string{"text/event-stream"}},
				Body:   io.NopCloser(strings.NewReader(sse))},
			nil
	})}
	request := func(method, path string, body any, cookie string, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		if method != "GET" {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	request("GET", "/api/v1/agent/skills", nil, "", 401)
	catalog := request("GET", "/api/v1/agent/skills", nil, token, 200)
	if strings.Contains(catalog.Body.String(),
		"Instructions") ||
		strings.Contains(catalog.Body.String(),
			"skill-fixture-private") {
		t.Fatal("private catalog")
	}
	var first agent.Run
	var firstInput agent.Input
	var firstArtifact agent.Artifact
	packageFrozen := false
	for index, skill := range skills.Catalog() {
		input := agent.Input{RequestID: fmt.Sprintf("88a46180-e382-49f4-9a2f-%012d",
			index+1),
			ModelID:       model.ID,
			ModelRevision: "chat-v1:1",
			SkillID:       skill.ID,
			SkillRevision: skill.Revision,
			Text:          "制作一份" + skill.Name + "方案"}
		if index == 0 {
			invalid := input
			invalid.SkillID = "../../secrets"
			request("POST", "/api/v1/agent/runs", invalid, token, 400)
			invalid = input
			invalid.SkillRevision = "stale"
			request("POST", "/api/v1/agent/runs", invalid, token, 409)
		}
		var run agent.Run
		json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202).Body.Bytes(), &run)
		var duplicate agent.Run
		json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202).Body.Bytes(), &duplicate)
		if duplicate.ID != run.ID || run.SkillID != skill.ID || run.SkillRevision != skill.Revision {
			t.Fatal("skill idempotency")
		}
		var saved agent.Run
		db.ORM.First(&saved, "id = ?", run.ID)
		var snap map[string]any
		if e := modelService.OpenExecution(run.ID, saved.EncryptedSnapshot, &snap); e != nil {
			t.Fatal(e)
		}
		definition, _ := skills.Resolve(skill.ID, skill.Revision)
		if snap["instructions"] != definition.Instructions {
			t.Fatal("instructions not frozen")
		}
		if len(definition.Archive) > 0 {
			digest, ok := snap["skillPackageDigest"].(string)
			var stored struct{ Archive []byte }
			if !ok ||
				db.ORM.Table("creative_skill_packages").Select("archive").Where("digest=?",
					digest).Take(&stored).Error != nil ||
				!bytes.Equal(stored.Archive,
					definition.Archive) {
				t.Fatal("skill package not frozen")
			}
			resource := request("GET", "/api/v1/agent/runs/"+run.ID+"/skill-resource?path=SKILL.md", nil, token, 200)
			if resource.Header().Get("X-Content-Type-Options") != "nosniff" || resource.Body.Len() == 0 {
				t.Fatal("missing download protection")
			}
			request("GET", "/api/v1/agent/runs/"+run.ID+"/skill-resource?path=../secret", nil, token, 400)

			packageFrozen = true
		}
		if index == 0 {
			first, firstInput = run, input
			// Simulates an already accepted instruction revision absent from the current registry.
			snap["instructions"] = definition.Instructions + "\nfrozen-skill-marker"
			sealed, e := modelService.SealExecution(run.ID, snap)
			if e != nil {
				t.Fatal(e)
			}
			db.ORM.Model(&saved).Update("encrypted_snapshot", sealed)
		}
		if e := service.Execute(ctx, run.ID); e != nil {
			t.Fatal(e)
		}
		detail, e := service.Run(ctx, "skill-test-user", run.ID, false)
		if e != nil || detail.Run.Status != "succeeded" {
			t.Fatal("skill did not execute",
				skill.ID,
				e,
				detail.Run.ErrorCode,
				"posts",
				posts.Load(),
				"steps",
				mustJSON(detail.Steps),
				"messages",
				mustJSON(detail.Messages))
		}
		var artifact agent.Artifact
		if e := db.ORM.First(&artifact, "run_id = ?", run.ID).Error; e != nil {
			t.Fatal(e)
		}
		if !strings.Contains(artifact.Content, input.Text) {
			t.Fatal("draft content missing")
		}
		if index == 0 {
			firstArtifact = artifact
		}
		request("GET", "/api/v1/agent/artifacts/"+artifact.ID, nil, other, 404)
		request("GET", "/api/v1/agent/sessions/"+run.SessionID, nil, other, 404)
		request("GET", "/api/v1/agent/sessions/"+run.SessionID, nil, token, 200)
	}
	if !frozenSeen.Load() || !packageFrozen || posts.Load() != int32(2*len(skills.Catalog())) {
		t.Fatal("frozen instructions or repeated execution", posts.Load())
	}
	// Skills are turn-scoped input tokens: a later turn may select a different reviewed skill.
	change := firstInput
	change.RequestID = "88a46180-e382-49f4-9a3f-000000000099"
	change.SessionID = first.SessionID
	change.ExpectedRevision = 1
	change.SkillID = skills.Catalog()[1].ID
	change.SkillRevision = skills.Catalog()[1].Revision
	var switched agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", change, token, 202).Body.Bytes(), &switched)
	if switched.SkillID != change.SkillID {
		t.Fatal("session skill did not change")
	}
	if e := service.Execute(ctx, switched.ID); e != nil {
		t.Fatal(e)
	}
	removed := change
	removed.RequestID = "88a46180-e382-49f4-9a3f-000000000101"
	removed.ExpectedRevision = 2
	removed.SkillID = ""
	removed.SkillRevision = ""
	removed.Text = "不使用技能继续"
	var withoutSkill agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", removed, token, 202).Body.Bytes(), &withoutSkill)
	if withoutSkill.SkillID != "" {
		t.Fatal("session skill was not removed")
	}
	if e := service.Execute(ctx, withoutSkill.ID); e != nil {
		t.Fatal(e)
	}
	change.RequestID = "88a46180-e382-49f4-9a3f-000000000102"
	change.ExpectedRevision = 3
	change.SkillID = firstInput.SkillID
	change.SkillRevision = firstInput.SkillRevision
	change.Text = "把刚才方案改成雨夜"
	var revised agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", change, token, 202).Body.Bytes(), &revised)
	if e := service.Execute(ctx, revised.ID); e != nil {
		t.Fatal(e)
	}
	var drafts []agent.Artifact
	db.ORM.Where("session_id = ?", first.SessionID).Find(&drafts)
	original, _ := service.Artifact(ctx, "skill-test-user", firstArtifact.ID)
	if len(drafts) != 4 || original.Content != firstArtifact.Content {
		t.Fatal("revision replaced prior draft", len(drafts), original.Content == firstArtifact.Content)
	}
	// Queue failure rolls back skill/title/session and run atomically.
	db.ORM.Exec("CREATE FUNCTION skill_reject_job() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN " +
		"IF NEW.kind = 'opengencanvas.agent.v1' THEN RAISE EXCEPTION 'fixture'; END IF; " +
		"RETURN NEW; END $$")
	db.ORM.Exec("CREATE TRIGGER skill_reject BEFORE INSERT ON river_job FOR EACH ROW EXECUTE " +
		"FUNCTION skill_reject_job()")
	rollback := firstInput
	rollback.RequestID = "88a46180-e382-49f4-9a3f-000000000100"
	request("POST", "/api/v1/agent/runs", rollback, token, 500)
	db.ORM.Exec("DROP TRIGGER skill_reject ON river_job")
	db.ORM.Exec("DROP FUNCTION skill_reject_job()")
	var count int64
	db.ORM.Model(&agent.Session{}).Where("user_id = ?", "skill-test-user").Count(&count)
	if count != int64(len(skills.Catalog())) {
		t.Fatal("skill session escaped rollback", count)
	}

	// Opt-in browser fixture uses the same authenticated handlers, PostgreSQL and River.
	if address := os.Getenv("CREATIVE_SKILLS_UI_ADDR"); address != "" {
		if address != "127.0.0.1:18191" {
			t.Fatal("loopback fixture address required")
		}
		if e := queue.Start(ctx); e != nil {
			t.Fatal(e)
		}
		defer queue.Stop(context.Background())
		listener, e := net.Listen("tcp", address)
		if e != nil {
			t.Fatal(e)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("Creative skills browser fixture ready")
		deadline := time.Now().Add(25 * time.Minute)
		for time.Now().Before(deadline) {
			if _, e := os.Stat(os.Getenv("CREATIVE_SKILLS_UI_STOP")); e == nil {
				break
			}
			time.Sleep(time.Second)
		}
	}
}
