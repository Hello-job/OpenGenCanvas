package httpapitest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

// Opt-in browser fixture. Only called after TestAgentTodosIntegration has verified
// an isolated database. Its transport never opens a provider network connection.

func prepareAgentUIFixture(t *testing.T, db *database.DB, service *agent.Service) {
	t.Helper()
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Messages []struct {
				Role    string          `json:"role"`
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
		}
		if e := json.NewDecoder(req.Body).Decode(&body); e != nil {
			return nil, e
		}
		text, calls := "", 0
		for _, message := range body.Messages {
			if message.Role == "user" {
				_ = json.Unmarshal(message.Content, &text)
				calls = 0
			}
			if message.Role == "tool" {
				calls++
			}
		}
		if strings.Contains(text, "模拟结果未知") && calls >= 3 {
			return nil, errors.New("fixture response lost")
		}
		var run agent.Run
		if e := db.ORM.Where("user_id = ? AND status = ?", "todo-test-user", "running").First(&run).Error; e != nil {
			return nil, e
		}
		list, e := service.Todos(req.Context(), run.UserID, run.SessionID)
		if e != nil {
			return nil, e
		}
		name := "get_todo_list"
		args := map[string]any{}
		if calls == 1 && len(list.Items) == 0 {
			name = "update_todo_list"
			args = map[string]any{"expectedRevision": list.Revision, "changes": []any{map[string]any{"title": "编写分镜草稿", "requiresArtifact": true}, map[string]any{"title": "检查镜头连贯性"}}}
		} else if calls == 2 && len(list.Items) > 0 && list.Items[0].Status != "completed" {
			name = "update_todo_list"
			args = map[string]any{"expectedRevision": list.Revision, "changes": []any{map[string]any{"taskId": list.Items[0].ID, "status": "in_progress"}}}
		} else if calls == 3 {
			name = "save_creative_draft"
			args = map[string]any{"title": "分镜草稿", "content": "清晨，镜头缓缓推进街角咖啡店。\n\n模拟上游验收内容。"}
		} else if calls == 4 && len(list.Items) > 0 && list.Items[0].Status == "in_progress" {
			var artifact agent.Artifact
			if e := db.ORM.Where("run_id = ?", run.ID).First(&artifact).Error; e != nil {
				return nil, e
			}
			name = "update_todo_list"
			args = map[string]any{"expectedRevision": list.Revision, "changes": []any{map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "分镜草稿已保存", "artifactId": artifact.ID}}}
		}
		if name == "update_todo_list" {
			args["reason"] = "模拟执行进度"
		}
		delta := map[string]any{"content": "草稿已保存，镜头连贯性检查待继续。"}
		finish := "stop"
		if calls < 5 {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("ui_%d", calls), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}
			finish = "tool_calls"
		}
		reader, writer := io.Pipe()
		go func() {
			defer writer.Close()
			emit := func(d any, f any) {
				_, _ = fmt.Fprintf(writer, "data: %s\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": d, "finish_reason": f}}}))
			}
			emit(map[string]any{"reasoning_content": "先读取当前画布与可用模型，再执行用户确认的创作任务。"}, nil)
			duration := time.Second
			if strings.Contains(text, "模拟慢速") {
				duration = 10 * time.Second
			}
			select {
			case <-time.After(duration):
			case <-req.Context().Done():
				return
			}
			emit(delta, nil)
			emit(map[string]any{}, finish)
			_, _ = io.WriteString(writer, "data: [DONE]\n\n")
		}()
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: reader}, nil
	})}
}

func serveAgentUIFixture(t *testing.T, handler http.Handler) {
	t.Helper()
	listener, e := net.Listen("tcp", "127.0.0.1:18191")
	if e != nil {
		t.Fatal(e)
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go server.Serve(listener)
	t.Log("Agent UI fixture ready: 127.0.0.1:18191")
	deadline := time.Now().Add(25 * time.Minute)
	for time.Now().Before(deadline) {
		if _, e := os.Stat(os.Getenv("AGENT_UI_FIXTURE")); e == nil {
			return
		}
		time.Sleep(time.Second)
	}
}

// Canvas routes stay authenticated and use the same disposable database. No media
// model is enabled; the transport rejects network use even if a test submits one.
func registerAgentCanvasFixture(t *testing.T, router *gin.Engine, db *database.DB,
	accounts *auth.Service, modelService *storefront.Service) {
	t.Helper()
	canvases := canvas.New(db.ORM)
	canvasapi.Register(router, accounts, canvases)
	registerModelRoutes(router, accounts, modelService)
	local, e := storage.NewLocal(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	media := generation.New(db, modelService, &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		return nil, errors.New("media network disabled in agent UI fixture")
	})}}, local)
	mediaapi.Register(router, accounts, media)
	if _, e := canvases.Create(context.Background(), "todo-test-user", "a6e00000-0000-4000-8000-000000000001", "Agent 浮动面板演示"); e != nil {
		t.Fatal(e)
	}
}

// Opt-in UI for the scoped-session scenario; all routes and saves use the real services.
func registerAgentScopeUI(t *testing.T, router *gin.Engine, db *database.DB, accounts *auth.Service,
	modelService *storefront.Service, service *agent.Service, canvases *canvas.Service,
	user, password, a, b, sessionID string) {
	t.Helper()
	canvasapi.Register(router, accounts, canvases)
	registerModelRoutes(router, accounts, modelService)
	local, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	service.Media = generation.New(db, modelService, nil, local)
	service.Media.Canvases = canvases
	mediaapi.Register(router, accounts, service.Media)
	t.Logf("Scope UI: email=%s@example.test password=%s canvasA=%s canvasB=%s sessionA=%s",
		user, password, a, b, sessionID)
	serveAgentUIFixture(t, router)
}
