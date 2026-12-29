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
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func TestAgentTodosIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 90 * time.Second
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		timeout = 30 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	hashed, _ := auth.HashPassword("Todo fixture password 123!")
	for _, suffix := range []string{"user", "other"} {
		if e := db.ORM.Create(&auth.User{ID: "todo-test-" + suffix, Email: "todo-" + suffix + "@example.test", PasswordHash: hashed, Role: "user"}).Error; e != nil {
			t.Fatal(e)
		}
	}
	defer func() {
		for _, table := range []string{"agent_events", "agent_artifacts", "agent_steps", "agent_messages"} {
			db.ORM.Exec("DELETE FROM " + table + " WHERE run_id IN (SELECT id FROM agent_runs WHERE user_id LIKE 'todo-test-%')")
		}
		db.ORM.Exec("DELETE FROM agent_runs WHERE user_id LIKE 'todo-test-%'")
		db.ORM.Exec("DELETE FROM agent_sessions WHERE user_id LIKE 'todo-test-%'")
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'todo-test-%'")
		db.ORM.Exec("DELETE FROM published_models WHERE connection_id IN (SELECT id FROM provider_connections WHERE name = 'Todo fixture')")
		db.ORM.Exec("DELETE FROM provider_connections WHERE name = 'Todo fixture'")
	}()
	publicURL := "http://localhost:3030"
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		publicURL = "http://127.0.0.1:3031"
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, token, e := accounts.Login(ctx, "todo-user@example.test", "Todo fixture password 123!")
	if e != nil {
		t.Fatal(e)
	}
	_, other, e := accounts.Login(ctx, "todo-other@example.test", "Todo fixture password 123!")
	if e != nil {
		t.Fatal(e)
	}
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{11}, 32)))
	enabled := true
	connection, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Todo fixture", Provider: "openai-compatible", BaseURL: "https://todo.example.com/v1", APIKey: "todo-fixture-secret", Enabled: &enabled})
	if e != nil {
		t.Fatal(e)
	}
	upstream := "todo-fixture"
	window, output := 128000, 8192
	config := models.ChatConfig{CompatibilityProfile: "openai-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Todo fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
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
	readHTTP := func(sid, cookie string, want int) agent.TodoList {
		t.Helper()
		req := httptest.NewRequest("GET", "/api/v1/agent/sessions/"+sid+"/todos", nil)
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("todos HTTP %d: %s", out.Code, out.Body.String())
		}
		var list agent.TodoList
		if want == 200 {
			if e := json.Unmarshal(out.Body.Bytes(), &list); e != nil {
				t.Fatal(e)
			}
			if out.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("cache policy")
			}
		}
		return list
	}
	getList := func(sid string) agent.TodoList {
		t.Helper()
		list, e := service.Todos(ctx, "todo-test-user", sid)
		if e != nil {
			t.Fatal(e)
		}
		return list
	}
	type action struct {
		name string
		args any
	}
	type nextAction func(agent.TodoList, agent.Run) action
	update := func(revision int64, changes ...map[string]any) action {
		return action{"update_todo_list", map[string]any{"expectedRevision": revision, "reason": "fixture update", "changes": changes}}
	}
	sse := func(delta any, finish string) string {
		return "data: " + mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}) + "\n\ndata: " + mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}) + "\n\ndata: [DONE]\n\n"
	}
	serial, posts := 0, 0
	var lastInput agent.Input
	execute := func(sid string, actions []nextAction, ending string) (agent.Detail, agent.TodoList) {
		t.Helper()
		serial++
		in := agent.Input{RequestID: fmt.Sprintf("61a00000-0000-4000-8000-%012d", serial), ModelID: model.ID, ModelRevision: "chat-v1:1", Text: "Plan and save the requested draft"}
		if sid != "" {
			session, _, e := service.Session(ctx, "todo-test-user", sid)
			if e != nil {
				t.Fatal(e)
			}
			in.SessionID = sid
			in.ExpectedRevision = session.Revision
		}
		run, e := service.Accept(ctx, "todo-test-user", in)
		if e != nil {
			t.Fatal(e)
		}
		lastInput = in
		index := 0
		service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
			posts++
			body, _ := io.ReadAll(req.Body)
			if !bytes.Contains(body, []byte("update_todo_list")) || !bytes.Contains(body, []byte("get_todo_list")) {
				return nil, errors.New("Todo tools missing from model contract")
			}
			delta := map[string]any{"content": "Fixture completed"}
			finish := "stop"
			if index < len(actions) {
				selected := actions[index](getList(run.SessionID), run)
				index++
				delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("todo_call_%d", index), "type": "function", "function": map[string]any{"name": selected.name, "arguments": mustJSON(selected.args)}}}}
				finish = "tool_calls"
			} else {
				switch ending {
				case "unknown":
					return nil, errors.New("fixture response lost")
				case "cancel":
					if _, e := service.Stop(ctx, "todo-test-user", run.ID); e != nil {
						return nil, e
					}
					return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader("fixture rejected"))}, nil
				case "rescue":
					if e := service.Execute(ctx, run.ID); e != nil {
						return nil, e
					}
					return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader("late response"))}, nil
				case "failure":
					return &http.Response{StatusCode: 401, Body: io.NopCloser(strings.NewReader("fixture unauthorized"))}, nil
				}
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(delta, finish)))}, nil
		})}
		if e := service.Execute(ctx, run.ID); e != nil {
			t.Fatal(e)
		}
		detail, e := service.Run(ctx, "todo-test-user", run.ID, false)
		if e != nil {
			t.Fatal(e)
		}
		return detail, getList(run.SessionID)
	}
	createTwo := func(list agent.TodoList, _ agent.Run) action {
		return update(list.Revision, map[string]any{"title": "Write draft", "requiresArtifact": true}, map[string]any{"title": "Review"})
	}
	startFirst := func(list agent.TodoList, _ agent.Run) action {
		return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "in_progress"})
	}
	saveDraft := func(agent.TodoList, agent.Run) action {
		return action{"save_creative_draft", map[string]any{"title": "Draft", "content": "Fixture scene"}}
	}
	findArtifact := func(run agent.Run) agent.Artifact {
		t.Helper()
		var a agent.Artifact
		if e := db.ORM.First(&a, "run_id = ?", run.ID).Error; e != nil {
			t.Fatal(e)
		}
		return a
	}
	createAndStart := func(list agent.TodoList, _ agent.Run) action {
		return update(list.Revision, map[string]any{"title": "Write draft", "status": "in_progress", "requiresArtifact": true}, map[string]any{"title": "Review", "status": "pending"})
	}
	t.Run("create and start atomically", func(t *testing.T) {
		detail, current := execute("", []nextAction{createAndStart,
			func(list agent.TodoList, r agent.Run) action {
				if list.Revision != 1 || len(list.Items) != 2 {
					t.Fatalf("create/start did not commit in one revision: %+v", list)
				}
				item := list.Items[0]
				if item.Status != "in_progress" || item.Attempt != 1 || item.StartedAt == nil || item.FinishedAt != nil || item.ActiveRunID == nil || *item.ActiveRunID != r.ID {
					t.Fatalf("missing start metadata: %+v", item)
				}
				readHTTP(list.SessionID, other, 404)
				if restored := readHTTP(list.SessionID, token, 200); restored.Items[0].Status != "in_progress" {
					t.Fatal("active task not restored")
				}
				return saveDraft(list, r)
			},
			func(list agent.TodoList, r agent.Run) action {
				return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "Saved draft", "artifactId": findArtifact(r).ID})
			},
		}, "")
		if detail.Run.Status != "succeeded" || current.Revision != 2 || current.Items[0].Status != "completed" || current.Items[1].Status != "pending" {
			t.Fatalf("create/start/deliver failed: %+v %+v", detail.Run, current)
		}
		for _, step := range detail.Steps {
			if step.Outcome != "success" {
				t.Fatalf("unexpected failed step: %+v", step)
			}
			if step.Name == "save_creative_draft" && (step.TaskID == nil || *step.TaskID != current.Items[0].ID) {
				t.Fatal("create/start did not bind subsequent work to the task")
			}
		}
	})
	t.Run("field diagnostics and corrected plan commit", func(t *testing.T) {
		detail, current := execute("", []nextAction{
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{"title": "诊断恢复任务", "dependsOn": []string{"TBD"}})
			},
			func(list agent.TodoList, _ agent.Run) action {
				if list.Revision != 0 || len(list.Items) != 0 {
					t.Fatal("schema failure changed plan")
				}
				return update(list.Revision, map[string]any{"title": "诊断恢复任务", "status": "in_progress"})
			},
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{
					"taskId": list.Items[0].ID, "status": "completed", "summary": "已完成",
				})
			},
		}, "")
		if current.Items[0].Status != "completed" || current.Revision != 2 {
			t.Fatal(current)
		}
		failures := 0
		for _, step := range detail.Steps {
			if step.ErrorCode != "invalid_tool_arguments" {
				continue
			}
			failures++
			receipt := string(step.Result)
			if !strings.Contains(receipt, "/changes/0/dependsOn/0") || !strings.Contains(receipt, "真实 ID") {
				t.Fatal("missing durable field diagnostic", receipt)
			}
		}
		if failures != 1 {
			t.Fatalf("wanted one rejected attempt, got %d", failures)
		}
		restored, err := service.Run(ctx, "todo-test-user", detail.Run.ID, false)
		if err != nil || len(restored.Steps) != len(detail.Steps) {
			t.Fatal("reload lost steps", err)
		}
		if os.Getenv("AGENT_UI_FIXTURE") != "" {
			t.Log("Recovered tools browser session:", detail.Run.SessionID)
		}
	})
	t.Run("draft saves without a plan and can be referenced later", func(t *testing.T) {
		draftRun, empty := execute("", []nextAction{saveDraft}, "")
		if draftRun.Run.Status != "succeeded" || empty.Revision != 0 ||
			len(empty.Items) != 0 || draftRun.Run.TaskID != nil {
			t.Fatal("ordinary draft created or required a Todo", draftRun.Run, empty)
		}
		artifact := findArtifact(draftRun.Run)
		for _, step := range draftRun.Steps {
			if step.Name == "save_creative_draft" && (step.Outcome != "success" || step.TaskID != nil) {
				t.Fatal("independent draft save failed", step)
			}
		}
		for _, check := range []struct {
			cookie string
			status int
		}{{token, 200}, {other, 404}, {"", 401}} {
			req := httptest.NewRequest("GET", "/api/v1/agent/artifacts/"+artifact.ID, nil)
			if check.cookie != "" {
				req.AddCookie(&http.Cookie{Name: sessionCookie, Value: check.cookie})
			}
			out := httptest.NewRecorder()
			router.ServeHTTP(out, req)
			if out.Code != check.status {
				t.Fatalf("draft read status: %d", out.Code)
			}
		}
		before := posts
		if duplicate, err := service.Accept(ctx, "todo-test-user", lastInput); err != nil ||
			duplicate.ID != draftRun.Run.ID || posts != before {
			t.Fatal("draft request recovery changed identity or dispatched", err)
		}
		detail, current := execute(draftRun.Run.SessionID, []nextAction{
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{
					"title": "Review existing draft", "requiresArtifact": true, "artifactId": artifact.ID,
				})
			},
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{
					"taskId": list.Items[0].ID, "status": "completed", "summary": "Premature",
				})
			}, startFirst,
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{
					"taskId": list.Items[0].ID, "status": "completed", "summary": "Reviewed saved draft",
				})
			},
		}, "")
		if current.Revision != 3 || current.Items[0].Status != "completed" ||
			*current.Items[0].ArtifactID != artifact.ID {
			t.Fatal("existing draft could not be referenced", current)
		}
		errors := 0
		for _, step := range detail.Steps {
			if step.Outcome == "error" {
				errors++
				if step.ErrorCode != "todo_invalid_transition" {
					t.Fatal(step)
				}
			}
		}
		if errors != 1 {
			t.Fatal("premature completion not rejected")
		}
		var count int64
		if err := db.ORM.Model(&agent.Artifact{}).Where("session_id = ?", draftRun.Run.SessionID).
			Count(&count).Error; err != nil || count != 1 {
			t.Fatal("attaching a plan duplicated draft", count, err)
		}
	})
	t.Run("creation preserves state constraints", func(t *testing.T) {
		detail, current := execute("", []nextAction{createTwo,
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{"title": "Premature", "status": "in_progress", "dependsOn": []string{list.Items[0].ID}})
			},
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{"title": "First active", "status": "in_progress"}, map[string]any{"title": "Second active", "status": "in_progress"})
			},
			func(list agent.TodoList, _ agent.Run) action {
				return update(list.Revision, map[string]any{"title": "Skipped work", "status": "completed", "summary": "Not performed"})
			},
			func(list agent.TodoList, _ agent.Run) action {
				return update(0, map[string]any{"title": "Stale start", "status": "in_progress"})
			},
		}, "")
		codes := []string{}
		for _, step := range detail.Steps {
			if step.Outcome == "error" {
				codes = append(codes, step.ErrorCode)
			}
		}
		if strings.Join(codes, ",") != "todo_dependency_incomplete,todo_already_active,invalid_tool_arguments,todo_revision_conflict" {
			t.Fatal("creation validation", codes)
		}
		if detail.Run.Status != "succeeded" || current.Revision != 1 || len(current.Items) != 2 || current.Items[0].Status != "pending" || current.Items[1].Status != "pending" {
			t.Fatalf("invalid creation partially committed: %+v", current)
		}
	})
	successful, list := execute("", []nextAction{
		func(agent.TodoList, agent.Run) action { return action{"get_todo_list", map[string]any{}} }, createTwo, startFirst, saveDraft,
		func(list agent.TodoList, r agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "Saved the draft", "artifactId": findArtifact(r).ID}, map[string]any{"taskId": list.Items[1].ID, "status": "in_progress", "dependsOn": []string{list.Items[0].ID}})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[1].ID, "status": "completed", "summary": "Reviewed the draft"})
		},
	}, "")
	if successful.Run.Status != "succeeded" || list.Revision != 4 || len(list.Items) != 2 {
		t.Fatalf("Todo loop failed: status=%s code=%s list=%+v", successful.Run.Status, successful.Run.ErrorCode, list)
	}
	for _, item := range list.Items {
		if item.Status != "completed" || item.Attempt != 1 || item.ActiveRunID != nil || item.FinishedAt == nil || item.LastStepID == nil {
			t.Fatal("task completion contract", item)
		}
	}
	for _, step := range successful.Steps {
		if step.Name == "save_creative_draft" && (step.TaskID == nil || *step.TaskID != list.Items[0].ID) {
			t.Fatal("draft tool not linked to active task")
		}
		if step.Name == "update_todo_list" && step.TaskID != nil {
			t.Fatal("multi-item control tool incorrectly assigned to one task")
		}
	}
	page, e := service.Events(ctx, "todo-test-user", successful.Run.ID, 0, 100)
	if e != nil {
		t.Fatal(e)
	}
	taskEvents := 0
	for _, event := range page.Events {
		if event.Payload.Todo == nil {
			continue
		}
		taskEvents++
		if event.TaskID == nil || *event.TaskID != event.Payload.Todo.ID || event.Payload.TodoRevision < 1 || event.StepID == nil {
			t.Fatal("task event missing causal association")
		}
		if event.Sequence == list.EventCursor && event.Payload.TodoRevision != list.Revision {
			t.Fatal("list/event cursor mismatch")
		}
	}
	if taskEvents != 6 || list.EventRunID == nil || *list.EventRunID != successful.Run.ID {
		t.Fatal("task events missing", taskEvents)
	}
	readHTTP(list.SessionID, "", 401)
	readHTTP(list.SessionID, other, 404)
	restored := readHTTP(list.SessionID, token, 200)
	if string(mustJSONBytes(restored)) != string(mustJSONBytes(list)) {
		t.Fatal("durable list changed on HTTP restore")
	}
	before := posts
	duplicate, e := service.Accept(ctx, "todo-test-user", lastInput)
	if e != nil || duplicate.ID != successful.Run.ID || posts != before {
		t.Fatal("request recovery reran tasks", e)
	}
	unchanged := getList(list.SessionID)
	if unchanged.Revision != list.Revision {
		t.Fatal("duplicate request changed Todo revision")
	}
	// Validation errors become durable tool failures; no partial plan patch or version bump.
	conflict, after := execute(list.SessionID, []nextAction{
		func(list agent.TodoList, _ agent.Run) action {
			return update(999, map[string]any{"taskId": list.Items[0].ID, "title": "stale overwrite"})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "dependsOn": []string{list.Items[1].ID}})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "requiresArtifact": false})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{
				"taskId": list.Items[1].ID, "artifactId": "00000000-0000-4000-8000-000000000000",
			})
		},
	}, "")
	if conflict.Run.Status != "succeeded" || after.Revision != list.Revision {
		t.Fatal("invalid patches changed plan")
	}
	codes := []string{}
	for _, step := range conflict.Steps {
		if step.Kind == "tool" {
			codes = append(codes, step.ErrorCode)
		}
	}
	if strings.Join(codes, ",") != "todo_revision_conflict,todo_dependency_cycle,invalid_tool_arguments,todo_artifact_invalid" {
		t.Fatal("validation outcome", codes)
	}
	foreignArtifact := findArtifact(successful.Run)
	evidence, evidenceList := execute("", []nextAction{createTwo, startFirst,
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "Not actually saved"})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "Wrong draft", "artifactId": foreignArtifact.ID})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": restored.Items[0].ID, "status": "in_progress"})
		},
	}, "")
	if evidence.Run.Status != "succeeded" || evidenceList.Items[0].Status != "blocked" || evidenceList.Items[1].Status != "pending" {
		t.Fatal("unfinished task became complete")
	}
	codes = nil
	for _, step := range evidence.Steps {
		if step.Kind == "tool" && step.Outcome == "error" {
			codes = append(codes, step.ErrorCode)
		}
	}
	if strings.Join(codes, ",") != "todo_artifact_required,todo_artifact_invalid,todo_not_found" {
		t.Fatal("evidence isolation", codes)
	}
	// Resume the same task explicitly in a new run; attempts increase without replacing identity.
	resumed, resumedList := execute(evidence.Run.SessionID, []nextAction{startFirst, saveDraft,
		func(list agent.TodoList, r agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "Saved on explicit resume", "artifactId": findArtifact(r).ID})
		},
	}, "")
	if resumed.Run.Status != "succeeded" || resumedList.Items[0].ID != evidenceList.Items[0].ID || resumedList.Items[0].Attempt != 2 || resumedList.Items[0].Status != "completed" {
		t.Fatal("explicit task resume failed")
	}
	for _, ending := range []string{"cancel", "unknown", "failure", "rescue"} {
		t.Run(ending, func(t *testing.T) {
			detail, current := execute("", []nextAction{createTwo, startFirst, saveDraft}, ending)
			wantRun, wantTask := "uncertain", "blocked"
			if ending == "cancel" {
				wantRun, wantTask = "cancelled", "cancelled"
			}
			if ending == "failure" {
				wantRun, wantTask = "failed", "failed"
			}
			if detail.Run.Status != wantRun || current.Items[0].Status != wantTask || current.Items[1].Status != "pending" || current.Items[0].ActiveRunID != nil {
				t.Fatalf("run/task convergence: %s/%s", detail.Run.Status, current.Items[0].Status)
			}
			findArtifact(detail.Run)
			before := posts
			if e := service.Execute(ctx, detail.Run.ID); e != nil {
				t.Fatal(e)
			}
			if posts != before {
				t.Fatal("terminal recovery dispatched provider")
			}
		})
	}
	// Dependency validation, position swap, no-op version preservation, and atomic errors.
	dependencyRun, dependencyList := execute("", []nextAction{createTwo,
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "status": "in_progress"}, map[string]any{"taskId": list.Items[1].ID, "status": "in_progress"})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[1].ID, "dependsOn": []string{list.Items[0].ID}})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[1].ID, "status": "in_progress"})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "title": "This must roll back"}, map[string]any{"taskId": list.Items[1].ID, "status": "completed", "summary": "not started"})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "position": 1}, map[string]any{"taskId": list.Items[1].ID, "position": 0})
		},
		func(list agent.TodoList, _ agent.Run) action {
			return update(list.Revision, map[string]any{"taskId": list.Items[0].ID, "title": list.Items[0].Title})
		},
	}, "")

	codes = nil
	for _, step := range dependencyRun.Steps {
		if step.Kind == "tool" && step.Outcome == "error" {
			codes = append(codes, step.ErrorCode)
		}
	}
	if strings.Join(codes, ",") != "todo_already_active,todo_dependency_incomplete,todo_invalid_transition" {
		t.Fatal("dependency/active validation", codes)
	}
	if dependencyList.Revision != 3 || dependencyList.Items[0].Title != "Review" || dependencyList.Items[1].Title != "Write draft" {
		t.Fatal("atomic plan changes/no-op/reorder", dependencyList)
	}
	// Force receipt failure after task events were written: every Todo write must roll back.
	if e := db.ORM.Exec("CREATE FUNCTION todo_reject_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.type = 'tool_finished' AND NEW.payload->>'name' = 'update_todo_list' AND NEW.payload->>'outcome' = 'success' THEN RAISE EXCEPTION 'fixture'; END IF; RETURN NEW; END $$").Error; e != nil {
		t.Fatal(e)
	}
	if e := db.ORM.Exec("CREATE TRIGGER todo_reject_receipt BEFORE INSERT ON agent_events FOR EACH ROW EXECUTE FUNCTION todo_reject_receipt()").Error; e != nil {
		t.Fatal(e)
	}
	rolledBack, empty := execute("", []nextAction{createAndStart}, "")
	db.ORM.Exec("DROP TRIGGER todo_reject_receipt ON agent_events")
	db.ORM.Exec("DROP FUNCTION todo_reject_receipt()")
	if rolledBack.Run.Status != "failed" || empty.Revision != 0 || len(empty.Items) != 0 || empty.EventRunID != nil {
		t.Fatal("receipt rollback left plan state")
	}
	if rolledBack.Run.TaskID != nil {
		t.Fatal("receipt rollback left active task binding")
	}
	var count int64
	db.ORM.Model(&agent.Event{}).Where("run_id = ? AND type IN ('todo_created','todo_updated')", rolledBack.Run.ID).Count(&count)
	if count != 0 {
		t.Fatal("receipt rollback left task events")
	}
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		registerAgentCanvasFixture(t, router, db, accounts, modelService)
		prepareAgentUIFixture(t, db, service)
		if e := queue.Start(ctx); e != nil {
			t.Fatal(e)
		}
		serveAgentUIFixture(t, router)
		if e := queue.Stop(ctx); e != nil {
			t.Fatal(e)
		}
	}
	db.ORM.Model(&auth.User{}).Where("id = ?", "todo-test-user").Update("disabled", true)
	readHTTP(list.SessionID, token, 401)
}

func mustJSONBytes(v any) []byte { b, _ := json.Marshal(v); return b }
