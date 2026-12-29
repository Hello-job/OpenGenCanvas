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
	"testing"
	"time"

	"github.com/gin-gonic/gin"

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

type orchestrationHTTP struct {
	db       *database.DB
	accounts *auth.Service
	models   *storefront.Service
	service  *agent.Service
	canvases *canvas.Service
	router   *gin.Engine
	request  func(string, string, any, int) *httptest.ResponseRecorder
	modelID  string
	password string
}

func newOrchestrationHTTP(t *testing.T, user, cid string, provider func(*database.DB) *http.Client) orchestrationHTTP {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	t.Cleanup(func() { db.Close() })
	must(database.Migrate(ctx, db))
	password := "Orchestration fixture 123!"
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
		Name: "Orchestration HTTP", Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1",
		APIKey: "fixture-never-sent", Enabled: &enabled})
	must(err)
	window, output := 128000, 8192
	upstream := "deepseek-chat"
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens",
		ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
		AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID,
		TemplateID:    models.ChatTemplateID,
		Name:          "Orchestration HTTP",
		Enabled:       &enabled,
		UpstreamModel: &upstream,
		ChatConfig:    &config})
	must(err)
	publishScenarioModel(t, modelService, model.ID)
	runtime, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, err := agent.New(db, modelService, "node", runtime, "")
	must(err)
	service.SkillSandbox = skillruntime.Sandbox{Docker: "docker", Image: "opengencanvas-skill-runtime:local"}
	service.Client = provider(db)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	service.Queue, err = jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	must(err)
	must(service.Queue.Start(ctx))
	t.Cleanup(func() { _ = service.Queue.Stop(context.Background()) })
	canvases := canvas.New(db.ORM)
	service.Media = &generation.Service{Canvases: canvases}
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
	return orchestrationHTTP{db, accounts, modelService, service, canvases, router, request, model.ID, password}
}

func TestAgentOrchestrationHTTP(t *testing.T) {
	user, cid := "orchestration-http", "a6e00000-0000-4000-8000-000000000064"
	f := newOrchestrationHTTP(t, user, cid, orchestrationModelFixture)
	request := f.request
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}

	input := agent.Input{RequestID: "a6e00000-0000-4000-8000-000000000065", ModelID: f.modelID,
		ModelRevision: "chat-v1:1", Text: "生成文本文件，发布后等我审阅。",
		MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{CanvasID: cid}}}
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, 202).Body.Bytes(), &run))
	path := "/api/v1/agent/runs/" + run.ID + "?canvasId=" + cid
	detail := waitOrchestrationHTTP(t, request, path, "waiting_input")
	if len(detail.Delegations) != 1 || detail.Delegations[0].Run.Status != "succeeded" ||
		len(detail.Interactions) != 1 {
		t.Fatal("missing durable child/review", mustJSON(detail))
	}
	child := detail.Delegations[0]
	var diagnostics agent.RunDiagnostics
	reportPath := "/api/v1/agent/runs/" + run.ID + "/diagnostics?canvasId=" + cid
	must(json.Unmarshal(request("GET", reportPath, nil, 200).Body.Bytes(), &diagnostics))
	if len(diagnostics.Runs) != 2 || diagnostics.Runs[0].WaitingSince == nil ||
		diagnostics.Runs[0].NextAction != "answer_question" || diagnostics.Runs[1].RunID != child.Run.ID ||
		diagnostics.Runs[1].ParentRunID == nil || *diagnostics.Runs[1].ParentRunID != run.ID ||
		len(diagnostics.Runs[1].PublicationIDs) != 1 {
		t.Fatal("diagnostics missing pending root or child publication", diagnostics)
	}
	if child.Run.ParentRunID == nil || *child.Run.ParentRunID != run.ID {
		t.Fatal("wrong parent")
	}
	if strings.Contains(request("GET",
		"/api/v1/agent/sessions?canvasId="+cid,
		nil,
		200).Body.String(),
		child.Run.SessionID) {
		t.Fatal("internal session exposed")
	}
	request("GET", "/api/v1/agent/runs/"+child.Run.ID, nil, 404)
	request("GET", "/api/v1/agent/runs/"+child.Run.ID+"?canvasId="+cid, nil, 200)
	subjectPath := "/api/v1/agent/interactions/" + detail.Interactions[0].ID + "/subject"
	request("GET", subjectPath, nil, 404)
	var preview agent.ReviewPreview
	must(json.Unmarshal(request("GET", subjectPath+"?canvasId="+cid, nil, 200).Body.Bytes(), &preview))
	if preview.Kind != "code" || preview.Publication == nil || len(preview.Publication.Files) != 1 {
		t.Fatal("missing authorized review subject", preview)
	}
	if os.Getenv("AGENT_ORCHESTRATION_UI") != "" {
		registerAgentScopeUI(t,
			f.router,
			f.db,
			f.accounts,
			f.models,
			f.service,
			f.canvases,
			user,
			f.password,
			cid,
			cid,
			run.SessionID)
		return
	}
	answer := agent.InteractionResponse{RequestID: "a6e00000-0000-4000-8000-000000000066", ExpectedRevision: 1,
		Answers: []agent.Answer{{QuestionID: "review", OptionIDs: []string{"accept"}}}}
	answerPath := "/api/v1/agent/interactions/" + detail.Interactions[0].ID + "/response?canvasId=" + cid
	request("POST", answerPath, answer, 200)
	request("POST", answerPath, answer, 200)
	detail = waitOrchestrationHTTP(t, request, path, "succeeded")
	if len(detail.Delegations[0].Publications) != 1 {
		t.Fatal("duplicate publication")
	}
	t.Log("Real Pi process + River + PostgreSQL + Docker + HTTP review completed; model responses simulated")
}
func waitOrchestrationHTTP(t *testing.T, request func(string, string, any, int) *httptest.ResponseRecorder,
	path, want string) agent.Detail {
	t.Helper()
	deadline := time.Now().Add(45 * time.Second)
	for time.Now().Before(deadline) {
		var detail agent.Detail
		if err := json.Unmarshal(request("GET", path, nil, 200).Body.Bytes(), &detail); err != nil {
			t.Fatal(err)
		}
		if detail.Run.Status == want {
			return detail
		}
		if detail.Run.Status == "failed" || detail.Run.Status == "blocked" || detail.Run.Status == "uncertain" {
			t.Fatal("orchestration stopped", mustJSON(detail))
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("orchestration timed out")
	return agent.Detail{}
}
func orchestrationModelFixture(db *database.DB) *http.Client {
	return &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Messages []struct {
				Role string `json:"role"`
			} `json:"messages"`
			Tools []struct {
				Function struct {
					Name string `json:"name"`
				} `json:"function"`
			} `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		calls := 0
		for _, m := range body.Messages {
			if m.Role == "tool" {
				calls++
			}
		}
		code := false
		for _, tool := range body.Tools {
			if tool.Function.Name == "code_checkpoint" {
				code = true
			}
		}
		name, args := "", map[string]any{}
		if code {
			switch calls {
			case 0:
				name = "code_project_status"
			case 1:
				name = "code_checkpoint"
				args = map[string]any{"expectedRevision": 0, "readme": "Produces result.txt offline.",
					"language": "python",
					"source":   "from pathlib import Path\nPath('/workspace/out/result.txt').write_text('hello')",
					"files":    map[string]string{}, "args": []string{}}
			case 2:
				name = "code_run"
				args = map[string]any{"expectedRevision": 1}
			case 3:
				name = "code_publish"
				args = map[string]any{"expectedRevision": 1}
			}
		} else if calls == 0 {
			name = "delegate_code"
			args = map[string]any{"title": "生成文本文件", "brief": "Write result.txt with hello, then publish.",
				"expectedRevision": 0, "inputs": []any{}}
		} else if calls == 1 {
			var publication agent.CodePublication
			if err := db.ORM.Order("created_at DESC").First(&publication).Error; err != nil {
				return nil, err
			}
			name = "review_deliverable"
			args = map[string]any{"kind": "code", "id": publication.ID, "revision": "1"}
		}
		delta := map[string]any{"content": "文本文件已发布。"}
		finish := "stop"
		if name != "" {
			delta = map[string]any{"content": "正在准备可交付文件。", "tool_calls": []any{map[string]any{
				"index": 0, "id": fmt.Sprintf("call_%d", calls), "type": "function",
				"function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}
			finish = "tool_calls"
		}
		payload := fmt.Sprintf("data: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{
			"id": "fixture", "object": "chat.completion.chunk", "choices": []any{map[string]any{
				"index": 0, "delta": delta, "finish_reason": finish}}}))
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}},
			Body: io.NopCloser(strings.NewReader(payload))}, nil
	})}
}
