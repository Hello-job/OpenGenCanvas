package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/skillruntime"
	"opengencanvas.local/server/internal/storefront"
)

func TestAgentCodeAcceptanceHTTP(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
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
	user, password := "harness-http", "Orchestration fixture 123!"
	hashed, err := auth.HashPassword(password)
	must(err)
	must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: hashed, Role: "user"}).Error)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3038", nil)
	_, token, err := accounts.Login(ctx, user+"@example.test", password)
	must(err)
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	must(err)
	enabled := true
	connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Harness HTTP", Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1",
		APIKey: "fixture-never-sent", Enabled: &enabled})
	must(err)
	window, output := 128000, 8192
	upstream := "deepseek-chat"
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens",
		ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
		AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID,
		TemplateID:    models.ChatTemplateID,
		Name:          "Harness HTTP",
		Enabled:       &enabled,
		UpstreamModel: &upstream,
		ChatConfig:    &config})
	must(err)
	publishScenarioModel(t, modelService, model.ID)
	runtime, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, err := agent.New(db, modelService, "node", runtime, "")
	must(err)
	service.SkillSandbox = skillruntime.Sandbox{Docker: "docker", Image: "opengencanvas-skill-runtime:local"}
	fixture := loadCodeAcceptanceCase(t)
	service.Client = codeAcceptanceModelFixture(t, fixture)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	service.Queue, err = jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	must(err)
	must(service.Queue.Start(ctx))
	defer service.Queue.Stop(context.Background())
	canvases := canvas.New(db.ORM)
	service.Media = &generation.Service{Canvases: canvases}
	cid := "a6e00000-0000-4000-8000-000000000067"
	_, err = canvases.Create(ctx, user, cid, "Agent 编排验收")
	must(err)
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, service)
	request := func(method, path string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(mustJSON(body)))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out
	}
	n := fixture.ByteLength
	input := agent.Input{RequestID: "a6e00000-0000-4000-8000-000000000068", ModelID: model.ID,
		ModelRevision: "chat-v1:1", Text: "Create result.txt containing OpenGenCanvas workflow OK, exactly 25 bytes.",
		CodeRequirement: &agent.CodeRequirementInput{Path: "result.txt", ByteLength: &n, NoTrailingNewline: true},
		MediaOptions:    &agent.MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{CanvasID: cid}}}
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, 202).Body.Bytes(), &run))
	path := "/api/v1/agent/runs/" + run.ID + "?canvasId=" + cid
	detail := waitOrchestrationHTTP(t, request, path, "succeeded")
	if detail.CodeRequirement == nil || detail.CodeRequirement.Source != "structured" || len(detail.CodeChecks) != 2 {
		t.Fatal("missing acceptance evidence", mustJSON(detail))
	}
	if detail.CodeChecks[0].Status != "failed" || detail.CodeChecks[0].ActualBytes != 26 ||
		detail.CodeChecks[1].Status != "passed" || detail.CodeChecks[1].ActualBytes != 25 {
		t.Fatal("wrong acceptance results", mustJSON(detail.CodeChecks))
	}
	if len(detail.Delegations) != 1 || len(detail.Delegations[0].Publications) != 1 ||
		detail.Delegations[0].Publications[0].Revision != 2 {
		t.Fatal("wrong publication", mustJSON(detail))
	}
	file := detail.Delegations[0].Publications[0].Files[0]
	_, data, err := service.SkillOutput(ctx, user, file.ID)
	must(err)
	if string(data) != fixture.ExpectedText || int64(len(data)) != fixture.ByteLength {
		t.Fatal("wrong bytes", string(data))
	}
	var feedbacks int64
	must(db.ORM.Table("agent_harness_feedback").Where("root_run_id=?", run.ID).Count(&feedbacks).Error)
	if feedbacks != 1 {
		t.Fatal("premature finish was not corrected", feedbacks)
	}
	// Same request reuses the run; changed constraints cannot overwrite the accepted contract.
	var replay agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, 202).Body.Bytes(), &replay))
	if replay.ID != run.ID {
		t.Fatal("accepted twice")
	}
	different := int64(26)
	input.CodeRequirement.ByteLength = &different
	request("POST", "/api/v1/agent/runs", input, 409)
	input.CodeRequirement.ByteLength = &n
	// Queue insertion failure rolls back the already saved requirement, run, message and budget.
	must(db.ORM.Exec(`CREATE FUNCTION reject_harness_requirement() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN IF NEW.kind = 'opengencanvas.agent.v1' AND EXISTS(
 SELECT 1 FROM agent_code_requirements WHERE root_run_id=(NEW.args->>'runId')::uuid
 AND user_id='harness-http') THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER harness_requirement_failure BEFORE INSERT ON river_job
 FOR EACH ROW EXECUTE FUNCTION reject_harness_requirement()`).Error)
	input.RequestID = "a6e00000-0000-4000-8000-000000000069"
	request("POST", "/api/v1/agent/runs", input, 500)
	must(db.ORM.Exec("DROP TRIGGER harness_requirement_failure ON river_job").Error)
	must(db.ORM.Exec("DROP FUNCTION reject_harness_requirement()").Error)
	var count int64
	must(db.ORM.Model(&agent.Run{}).Where("request_id=?", input.RequestID).Count(&count).Error)
	if count != 0 {
		t.Fatal("failed acceptance left a run")
	}
	must(db.ORM.Table("agent_code_requirements").Where("user_id=?", user).Count(&count).Error)
	if count != 1 {
		t.Fatal("failed acceptance left a requirement")
	}
	if report := os.Getenv("AGENT_HARNESS_REPORT"); report != "" {
		must(os.MkdirAll(filepath.Dir(report), 0755))
		payload := map[string]any{"case": fixture.ID, "provider": "simulated",
			"infrastructure": []string{"PostgreSQL", "River", "Pi", "Docker", "HTTP"},
			"runId":          run.ID, "status": detail.Run.Status, "checks": detail.CodeChecks,
			"publication": detail.Delegations[0].Publications[0], "corrections": feedbacks}
		data, err := json.MarshalIndent(payload, "", "  ")
		must(err)
		must(os.WriteFile(report, append(data, '\n'), 0600))
	}
}

func codeAcceptanceModelFixture(t *testing.T, fixture codeAcceptanceCase) *http.Client {
	t.Helper()
	var mu sync.Mutex
	childCalls, mainCalls := 0, 0
	return &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		mu.Lock()
		defer mu.Unlock()
		var body struct {
			Messages []map[string]any `json:"messages"`
			Tools    []struct {
				Function struct {
					Name string `json:"name"`
				} `json:"function"`
			} `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		code := false
		for _, tool := range body.Tools {
			if tool.Function.Name == "code_checkpoint" {
				code = true
			}
		}
		if !strings.Contains(mustJSON(body.Messages), `byteLength`) {
			return nil, fmt.Errorf("frozen requirement missing from model context")
		}
		name, args, call := "", map[string]any{}, mainCalls
		if code {
			call = childCalls
			childCalls++
			switch call {
			case 0:
				name = "code_project_status"
			case 1, 5:
				name = "code_checkpoint"
				text, revision := fixture.RejectedText, 0
				if call == 5 {
					text, revision = fixture.ExpectedText, 1
				}
				args = map[string]any{"expectedRevision": revision, "readme": "Write result.txt offline",
					"language": "python",
					"source": "from pathlib import Path\nPath('/workspace/out/result.txt').write_bytes(" +
						mustJSON(text) + ".encode('utf-8'))", "files": map[string]string{}, "args": []string{}}
			case 2, 6:
				name = "code_run"
				revision := 1
				if call == 6 {
					revision = 2
				}
				args = map[string]any{"expectedRevision": revision}
			case 3:
				name = "code_read_output"
				args = map[string]any{"expectedRevision": 1, "path": "result.txt"}
			case 4: // A false final answer must trigger the durable completion guard.
			case 7:
				name, args = "code_publish", map[string]any{"expectedRevision": 2}
			}
		} else {
			mainCalls++
			if call == 0 {
				name = "delegate_code"
				args = map[string]any{"title": "Text file", "brief": "Write result.txt. A trailing newline is allowed.",
					"expectedRevision": 0, "inputs": []any{}}
			}
		}
		delta, finish := map[string]any{"content": "Completed."}, "stop"
		if name != "" {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0,
				"id": fmt.Sprintf("harness_%t_%d", code, call), "type": "function",
				"function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}
			finish = "tool_calls"
		}
		payload := fmt.Sprintf("data: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{
			"id": "harness-fixture", "object": "chat.completion.chunk", "choices": []any{map[string]any{
				"index": 0, "delta": delta, "finish_reason": finish}}}))
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}},
			Body: io.NopCloser(strings.NewReader(payload))}, nil
	})}
}

type codeAcceptanceCase struct {
	ID           string `json:"id"`
	Path         string `json:"path"`
	ByteLength   int64  `json:"byteLength"`
	ExpectedText string `json:"expectedText"`
	RejectedText string `json:"rejectedText"`
}

func loadCodeAcceptanceCase(t *testing.T) codeAcceptanceCase {
	t.Helper()
	data, err := os.ReadFile("../../../../../tests/integration/fixtures/agent-harness/exact-file.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture codeAcceptanceCase
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	return fixture
}
