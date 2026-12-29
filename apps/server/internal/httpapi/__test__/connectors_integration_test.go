package httpapitest

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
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

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/connectors"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	connectorsapi "opengencanvas.local/server/internal/httpapi/connectors"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestConnectorIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	hashed, _ := auth.HashPassword("Connector fixture password 123!")
	for _, name := range []string{"user", "other"} {
		if e = db.ORM.Create(&auth.User{ID: "connector-test-" + name, Email: "connector-" + name + "@example.test", PasswordHash: hashed, Role: "user"}).Error; e != nil {
			t.Fatal(e)
		}
	}
	defer func() {
		db.ORM.Exec("DELETE FROM image_task_outputs WHERE task_id IN (SELECT id FROM image_tasks WHERE user_id LIKE 'connector-test-%')")
		db.ORM.Exec("DELETE FROM agent_media_requests WHERE user_id LIKE 'connector-test-%'")
		for _, table := range []string{"agent_canvas_operations", "agent_artifacts", "agent_interactions", "agent_events", "agent_steps", "agent_messages"} {
			if e := db.ORM.Exec("DELETE FROM " + table + " WHERE run_id IN (SELECT id FROM agent_runs WHERE user_id LIKE 'connector-test-%')").Error; e != nil {
				t.Error("connector fixture cleanup", table, e)
			}
		}
		db.ORM.Exec(`DELETE FROM river_job WHERE kind = 'opengencanvas.agent.v1'
 AND args->>'runId' IN (SELECT id::text FROM agent_runs WHERE user_id LIKE 'connector-test-%')`)
		db.ORM.Exec("DELETE FROM agent_runs WHERE user_id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM agent_sessions WHERE user_id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM canvases WHERE owner_id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM river_job WHERE args->>'taskId' IN (SELECT id::text FROM image_tasks WHERE user_id LIKE 'connector-test-%')")
		db.ORM.Exec("DELETE FROM image_task_outputs WHERE task_id IN (SELECT id FROM image_tasks WHERE user_id LIKE 'connector-test-%')")
		db.ORM.Exec("DELETE FROM image_assets WHERE user_id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM video_assets WHERE user_id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM image_tasks WHERE user_id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'connector-test-%'")
		db.ORM.Exec("DELETE FROM published_models WHERE connection_id IN (SELECT id FROM provider_connections WHERE name LIKE 'Connector fixture%')")
		db.ORM.Exec("DELETE FROM provider_connections WHERE name LIKE 'Connector fixture%'")
		db.ORM.Exec("DELETE FROM agent_oauth_clients WHERE name LIKE 'Connector fixture%'")
	}()
	publicURL := os.Getenv("CONNECTOR_UI_PUBLIC_URL")
	if publicURL == "" {
		publicURL = "http://127.0.0.1:3030"
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, cookie, e := accounts.Login(ctx, "connector-user@example.test", "Connector fixture password 123!")
	if e != nil {
		t.Fatal(e)
	}
	_, otherCookie, _ := accounts.Login(ctx, "connector-other@example.test", "Connector fixture password 123!")
	modelService, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	if e != nil {
		t.Fatal(e)
	}
	enabled := true
	connection, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Connector fixture", Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1", APIKey: "connector-private-provider-key", Enabled: &enabled})
	if e != nil {
		t.Fatal(e)
	}
	upstream := "deepseek-chat"
	window, output := 128000, 8192
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens", IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "DeepSeek connector fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	if e != nil {
		t.Fatal(e)
	}
	publishScenarioModel(t, modelService, model.ID)
	path, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	s, e := agent.New(db, modelService, "node", path, "")
	if e != nil {
		t.Fatal(e)
	}
	canvases := canvas.New(db.ORM)
	mediaConnection, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Connector fixture media", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "connector-private-media-key", Enabled: &enabled})
	if e != nil {
		t.Fatal(e)
	}
	selections := map[string]*agent.MediaSelection{}
	for kind, template := range map[string]string{"image": "apimart:seedream-4.5", "video": "apimart:seedance-1.5-pro"} {
		m, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: mediaConnection.ID, TemplateID: template, Name: "Connector " + kind, Enabled: &enabled})
		if e != nil {
			t.Fatal(e)
		}
		publishScenarioModel(t, modelService, m.ID)
		catalog, e := modelService.Public(ctx)
		if e != nil {
			t.Fatal(e)
		}
		for _, row := range catalog {
			if row.ID == m.ID {
				selections[kind] = &agent.MediaSelection{ID: m.ID, Revision: row.Revision}
			}
		}
	}
	local, e := storage.NewLocal(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	var picture bytes.Buffer
	if e = png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 640, 360))); e != nil {
		t.Fatal(e)
	}
	video, e := os.ReadFile("../../storage/testdata/sample.mp4")
	if e != nil {
		t.Fatal(e)
	}
	var mediaPosts atomic.Int32
	var holdMedia atomic.Bool
	s.Media = generation.New(db, modelService, &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		reply := func(body string) *http.Response {
			return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}
		}
		if req.URL.Host == "connector-media.example.test" {
			if req.Header.Get("Authorization") != "" {
				t.Error("credentials on media download")
			}
			content := picture.Bytes()
			if strings.HasSuffix(req.URL.Path, ".mp4") {
				content = video
			}
			return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(content))}, nil
		}
		if req.URL.Host != "api.apimart.ai" || req.Header.Get("Authorization") != "Bearer connector-private-media-key" {
			return nil, errors.New("blocked nonfixture provider")
		}
		if req.Method == "POST" {
			n := mediaPosts.Add(1)
			var in map[string]any
			if e := json.NewDecoder(req.Body).Decode(&in); e != nil {
				return nil, e
			}
			if in["prompt"] == "ambiguous" {
				return nil, errors.New("simulated lost billable POST response")
			}
			kind := "image"
			if strings.Contains(req.URL.Path, "videos") {
				kind = "video"
			}
			return reply(fmt.Sprintf(`{"code":200,"data":[{"task_id":"%s_%d","status":"submitted"}]}`, kind, n)), nil
		}
		if holdMedia.Load() {
			return reply(`{"code":200,"data":{"status":"processing","progress":20}}`), nil
		}
		id := strings.TrimPrefix(req.URL.Path, "/v1/tasks/")
		key, ext := "images", "png"
		if strings.HasPrefix(id, "video_") {
			key, ext = "videos", "mp4"
		}
		return reply(fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed","result":{%q:[{"url":["https://connector-media.example.test/mock.%s"]}]}}}`, id, key, ext)), nil
	})}}, local)
	s.Media.Canvases = canvases
	var logs imageLog
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	queue, e := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: s.Register}, jobs.Registration{Queue: "images", Register: s.Media.Register})
	if e != nil {
		t.Fatal(e)
	}
	s.Queue = queue
	s.Media.Queue = queue
	releaseCLIStream := make(chan struct{})
	var posts atomic.Int32
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		if req.Header.Get("Authorization") != "Bearer connector-private-provider-key" {
			return nil, errors.New("invalid provider snapshot")
		}
		var body struct {
			Messages []struct {
				Role    string          `json:"role"`
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
		}
		if e := json.NewDecoder(req.Body).Decode(&body); e != nil {
			return nil, e
		}
		count := 0
		userText := ""
		for _, m := range body.Messages {
			if m.Role == "user" {
				_ = json.Unmarshal(m.Content, &userText)
			}
			if m.Role == "tool" {
				count++
			}
		}
		if strings.Contains(userText, cliStreamPrompt) {
			return cliStreamProvider(req.Context(), releaseCLIStream), nil
		}
		delta := map[string]any{"content": "草稿已保存。", "reasoning_content": "connector-private-reasoning"}
		finish := "stop"
		if count < 2 {
			name, args := "request_user_input", map[string]any{"questions": []agent.Question{{ID: "style", Title: "选择风格", Options: []agent.QuestionOption{{ID: "minimal", Label: "简洁"}}, AllowCustom: true}}}
			if count == 1 {
				name = "save_creative_draft"
				args = map[string]any{"title": "外部委托草稿", "content": "根据用户确认完成的创作草稿。"}
			}
			if strings.Contains(userText, "连接画布") {
				name, args = "ogc_read_canvas", map[string]any{}
				if count == 1 {
					name = "ogc_propose_edits"
					var current agent.Run
					if e := db.ORM.Where("user_id = ? AND status = 'running'", "connector-test-user").First(&current).Error; e != nil {
						return nil, e
					}
					doc, e := canvases.Get(req.Context(), current.UserID, current.MediaOptions.Context.CanvasID)
					if e != nil {
						return nil, e
					}
					args = map[string]any{"revision": doc.Canvas.Revision, "operations": []any{map[string]any{"type": "add_node", "nodeType": "text", "name": "委托草稿", "content": "外部 Agent 委托的文本", "x": 0, "y": 0}}}
				}
			}
			if strings.Contains(userText, "外部生成") {
				name, args = "list_available_models", map[string]any{}
				if count == 1 {
					kind := "image"
					if strings.Contains(userText, "视频") {
						kind = "video"
					}
					prompt := "外部自动生成"
					if strings.Contains(userText, "未知结果") {
						prompt = "ambiguous"
					}
					name, args = "ogc_create_media", map[string]any{
						"kind": kind, "prompt": prompt, "modelId": selections[kind].ID,
					}
					if strings.Contains(userText, "批量") {
						name = "ogc_create_media_batch"
						args = map[string]any{"items": []any{args, map[string]any{"kind": kind, "prompt": prompt + " 第二张", "modelId": selections[kind].ID}}}
					}
				}
			}
			delta["tool_calls"] = []any{map[string]any{"index": 0, "id": fmt.Sprintf("connector_tool_%d", count), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}
			finish = "tool_calls"
		}
		if strings.Contains(userText, "终端验收：复述上轮主题") {
			finish = "stop"
			delta = map[string]any{"content": "这个会话没有上轮主题。"}
			for _, m := range body.Messages {
				if m.Role == "user" && bytes.Contains(m.Content, []byte("终端验收：记住主题是春日花园")) {
					delta["content"] = "上轮主题是春日花园。"
				}
			}
		}
		raw := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}, "usage": map[string]int{"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30}}))
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(raw))}, nil
	})}
	if binary := os.Getenv("OPENGENCANVAS_CLI_TEST_BINARY"); binary != "" {
		if e := queue.Start(ctx); e != nil {
			t.Fatal(e)
		}
		defer queue.Stop(context.Background())
		t.Run("agent-cli", func(t *testing.T) {
			verifyAgentCLI(t, binary, s, cookie, model.ID, releaseCLIStream)
		})
		return
	}
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, s)
	connectorsapi.Register(router, accounts, s)
	canvasapi.Register(router, accounts, canvas.New(db.ORM))
	request := func(method, path string, body []byte, cookie, contentType string, csrf bool, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		req.Header.Set("Content-Type", contentType)
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	jsonRequest := func(method, path string, body any, cookie string, csrf bool, want int) *httptest.ResponseRecorder {
		return request(method, path, mustJSONBytes(body), cookie, "application/json", csrf, want)
	}
	t.Run("Codex native client registration", func(t *testing.T) {
		// Metadata captured from codex-cli 0.159.2, including its callback path.
		metadata := map[string]any{
			"client_name":                "Connector fixture Codex",
			"redirect_uris":              []string{"http://127.0.0.1:59019/callback/lb4A6_4mRT18"},
			"grant_types":                []string{"authorization_code", "refresh_token"},
			"token_endpoint_auth_method": "none",
			"response_types":             []string{"code"},
			"application_type":           "native",
		}
		out := jsonRequest("POST", "/api/v1/oauth/register", metadata, "", false, 201)
		var response struct {
			connectors.Client
			ApplicationType string `json:"application_type"`
			Method          string `json:"token_endpoint_auth_method"`
		}
		if e := json.Unmarshal(out.Body.Bytes(), &response); e != nil {
			t.Fatal(e)
		}
		var stored connectors.Client
		if e := db.ORM.First(&stored, "id = ?", response.ID).Error; e != nil {
			t.Fatal("registration not persisted", e)
		}
		if response.ApplicationType != "native" || response.Method != "none" || stored.RedirectURIs[0] != metadata["redirect_uris"].([]string)[0] {
			t.Fatal("native client metadata changed", response)
		}
		for _, overrides := range []map[string]any{
			{"application_type": "service"},
			{"token_endpoint_auth_method": "client_secret_basic"},
			{"grant_types": []string{"client_credentials"}},
			{"response_types": []string{"token"}},
			{"redirect_uris": []string{"http://evil.example/callback"}},
		} {
			invalid := map[string]any{}
			for key, value := range metadata {
				invalid[key] = value
			}
			for key, value := range overrides {
				invalid[key] = value
			}
			out := jsonRequest("POST", "/api/v1/oauth/register", invalid, "", false, 400)
			if !strings.Contains(out.Body.String(), "invalid_client_metadata") {
				t.Fatal("unexpected registration error", out.Body.String())
			}
		}
		var count int64
		if e := db.ORM.Model(&connectors.Client{}).Where("name = ?", metadata["client_name"]).Count(&count).Error; e != nil || count != 1 {
			t.Fatal("rejected registration persisted", count, e)
		}
	})
	register := func(name string) connectors.Client {
		var c connectors.Client
		out := jsonRequest("POST", "/api/v1/oauth/register", map[string]any{"client_name": "Connector fixture " + name, "redirect_uris": []string{"http://127.0.0.1:19191/callback"}, "token_endpoint_auth_method": "none"}, "", false, 201)
		if e := json.Unmarshal(out.Body.Bytes(), &c); e != nil {
			t.Fatal(e)
		}
		return c
	}
	client := register("main")
	verifier := strings.Repeat("a", 43)
	h := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(h[:])
	resource := accounts.PublicURL + "/api/v1/mcp"
	begin := func(c connectors.Client, scope string) string {
		values := url.Values{"response_type": {"code"}, "client_id": {c.ID}, "redirect_uri": {c.RedirectURIs[0]}, "state": {"fixture-state"}, "code_challenge": {challenge}, "code_challenge_method": {"S256"}, "resource": {resource}, "scope": {scope}}
		out := request("GET", "/api/v1/oauth/authorize?"+values.Encode(), nil, "", "", false, 302)
		u, _ := url.Parse(out.Header().Get("Location"))
		return u.Query().Get("request")
	}
	consent := func(id, cookie, canvasID string, approve bool, want int) url.Values {
		out := jsonRequest("POST", "/api/v1/connectors/authorization/"+id, map[string]any{"approve": approve, "canvasId": canvasID}, cookie, true, want)
		if want != 200 {
			return nil
		}
		var response struct {
			RedirectURL string `json:"redirectUrl"`
		}
		_ = json.Unmarshal(out.Body.Bytes(), &response)
		u, _ := url.Parse(response.RedirectURL)
		return u.Query()
	}
	exchange := func(code, verifier, resource, clientID string, want int) connectors.TokenResponse {
		values := url.Values{"grant_type": {"authorization_code"}, "client_id": {clientID}, "code": {code}, "code_verifier": {verifier}, "redirect_uri": {client.RedirectURIs[0]}, "resource": {resource}}
		out := request("POST", "/api/v1/oauth/token", []byte(values.Encode()), "", "application/x-www-form-urlencoded", false, want)
		var token connectors.TokenResponse
		_ = json.Unmarshal(out.Body.Bytes(), &token)
		return token
	}
	jsonRequest("GET", "/api/v1/connectors", nil, "", false, 401)
	jsonRequest("POST", "/api/v1/oauth/register", map[string]any{"client_name": "unsafe", "redirect_uris": []string{"http://evil.example/callback"}}, "", false, 400)
	requestID := begin(client, "agent:read agent:run")
	jsonRequest("GET", "/api/v1/connectors/authorization/"+requestID, nil, "", false, 401)
	jsonRequest("POST", "/api/v1/connectors/authorization/"+requestID, map[string]any{"approve": true}, cookie, false, 403)
	callback := consent(requestID, cookie, "", true, 200)
	if callback.Get("state") != "fixture-state" || callback.Get("iss") != accounts.PublicURL {
		t.Fatal("OAuth state/issuer lost")
	}
	consent(requestID, cookie, "", true, 404)
	exchange(callback.Get("code"), "wrong", resource, client.ID, 400)
	exchange(callback.Get("code"), verifier, "https://wrong.example/mcp", client.ID, 400)
	exchange(callback.Get("code"), verifier, resource, register("wrong-client").ID, 400)
	token := exchange(callback.Get("code"), verifier, resource, client.ID, 200)
	exchange(callback.Get("code"), verifier, resource, client.ID, 400)
	if token.AccessToken == "" || token.RefreshToken == "" {
		t.Fatal("missing tokens")
	}
	if posts.Load() != 0 {
		t.Fatal("connecting dispatched billable request")
	}
	denied := consent(begin(client, "agent:read"), cookie, "", false, 200)
	if denied.Get("error") != "access_denied" {
		t.Fatal("denial ignored")
	}
	server := httptest.NewServer(router)
	defer server.Close()
	mcpSession := func(raw string) *mcp.ClientSession {
		t.Helper()
		client := mcp.NewClient(&mcp.Implementation{Name: "connector-integration", Version: "1"}, nil)
		httpClient := &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
			copy := req.Clone(req.Context())
			copy.Header.Set("Authorization", "Bearer "+raw)
			return http.DefaultTransport.RoundTrip(copy)
		})}
		session, e := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/api/v1/mcp", HTTPClient: httpClient}, nil)
		if e != nil {
			t.Fatal(e)
		}
		t.Cleanup(func() { session.Close() })
		return session
	}
	main := mcpSession(token.AccessToken)
	call := func(session *mcp.ClientSession, name string, args any, wantError bool) json.RawMessage {
		t.Helper()
		out, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if e != nil {
			t.Fatal(name, e)
		}
		if out.IsError != wantError {
			t.Fatalf("%s: error=%v, content=%v", name, out.IsError, out.Content)
		}
		raw, _ := json.Marshal(out.StructuredContent)
		if !wantError && string(raw) == "null" {
			t.Fatal("missing structured result", name)
		}
		if bytes.Contains(raw, []byte("connector-private")) {
			t.Fatal("private content exposed")
		}
		return raw
	}
	tools, e := main.ListTools(ctx, nil)
	if e != nil || len(tools.Tools) != 9 {
		t.Fatal("tools discovery", e)
	}
	call(main, "list_agent_capabilities", map[string]any{}, false)
	input := connectors.StartInput{RequestID: "c06e0000-0000-4000-8000-000000000001", ModelID: model.ID, ModelRevision: "chat-v1:1", Text: "写一个简短创作草稿"}
	var run, duplicate agent.Run
	_ = json.Unmarshal(call(main, "start_agent_run", input, false), &run)
	_ = json.Unmarshal(call(main, "start_agent_run", input, false), &duplicate)
	if run.ID != duplicate.ID {
		t.Fatal("duplicate run")
	}
	changed := input
	changed.Text = "changed"
	call(main, "start_agent_run", changed, true)
	var count int64
	db.ORM.Table("river_job").Where("kind = ? AND args->>'runId' = ?", "opengencanvas.agent.v1", run.ID).Count(&count)
	if count != 1 {
		t.Fatal("duplicate queue job")
	}
	secondTokens := exchange(consent(begin(client, "agent:read agent:run"), cookie, "", true, 200).Get("code"), verifier, resource, client.ID, 200)
	second := mcpSession(secondTokens.AccessToken)
	call(second, "get_agent_run", map[string]any{"runId": run.ID}, true)
	call(second, "start_agent_run", input, true)
	continued := input
	continued.RequestID = "c06e0000-0000-4000-8000-000000000002"
	continued.SessionID = run.SessionID
	continued.ExpectedRevision = 1
	call(second, "start_agent_run", continued, true)
	otherTokens := exchange(consent(begin(client, "agent:read agent:run"), otherCookie, "", true, 200).Get("code"), verifier, resource, client.ID, 200)
	other := mcpSession(otherTokens.AccessToken)
	call(other, "get_agent_run", map[string]any{"runId": run.ID}, true)
	readTokens := exchange(consent(begin(client, "agent:read"), cookie, "", true, 200).Get("code"), verifier, resource, client.ID, 200)
	read := mcpSession(readTokens.AccessToken)
	call(read, "start_agent_run", input, true)
	// A pre-upgrade manual grant is never silently widened by refresh or execution.
	legacyTokens := exchange(consent(begin(client, "agent:read agent:run"), cookie, "", true, 200).Get("code"), verifier, resource, client.ID, 200)
	legacyGrant, _, e := (&connectors.Service{DB: db, PublicURL: accounts.PublicURL}).Authenticate(ctx, legacyTokens.AccessToken)
	if e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Model(&connectors.Grant{}).Where("id = ?", legacyGrant.ID).Update("automatic_execution", false).Error; e != nil {
		t.Fatal(e)
	}
	legacySession := mcpSession(legacyTokens.AccessToken)
	legacyInput := input
	legacyInput.RequestID = "c06e0000-0000-4000-8000-000000000007"
	call(legacySession, "start_agent_run", legacyInput, true)
	var legacyRuns int64
	db.ORM.Model(&agent.Run{}).Where("request_id = ?", legacyInput.RequestID).Count(&legacyRuns)
	if legacyRuns != 0 {
		t.Fatal("old manual authority created a billable run")
	}
	// Browser cookies and URI tokens never authenticate MCP requests.
	for _, suffix := range []string{"", "?access_token=" + token.AccessToken} {
		out := request("POST", "/api/v1/mcp"+suffix, mustJSONBytes(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}), cookie, "application/json", false, 401)
		if !strings.Contains(out.Header().Get("WWW-Authenticate"), "oauth-protected-resource") {
			t.Fatal("missing resource discovery challenge")
		}
	}
	// Legacy protocol clients use the SDK compatibility path, without server-side session state.
	legacy := httptest.NewRequest("POST", "/api/v1/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"legacy-fixture","version":"1"}}}`))
	legacy.Header.Set("Authorization", "Bearer "+token.AccessToken)
	legacy.Header.Set("Content-Type", "application/json")
	legacy.Header.Set("Accept", "application/json, text/event-stream")
	legacyResult := httptest.NewRecorder()
	router.ServeHTTP(legacyResult, legacy)
	if legacyResult.Code != 200 || !strings.Contains(legacyResult.Body.String(), "2025-11-25") {
		t.Fatal("legacy MCP initialization failed", legacyResult.Code, legacyResult.Body.String())
	}
	var elevated map[string]any
	_ = json.Unmarshal(mustJSONBytes(input), &elevated)
	elevated["permissionMode"] = "automatic"
	elevation, e := main.CallTool(ctx, &mcp.CallToolParams{Name: "start_agent_run", Arguments: elevated})
	if e == nil && !elevation.IsError {
		t.Fatal("unexpected extra execution permission accepted")
	}
	// User-selected canvas scope is authoritative and cannot reference another account's canvas.
	ownedCanvas := "c06e0000-0000-4000-8000-000000000020"
	otherCanvas := "c06e0000-0000-4000-8000-000000000021"
	if _, e = canvases.Create(ctx, "connector-test-user", ownedCanvas, "授权画布"); e != nil {
		t.Fatal(e)
	}
	if _, e = canvases.Create(ctx, "connector-test-other", otherCanvas, "其他账户画布"); e != nil {
		t.Fatal(e)
	}
	canvasConsent := begin(client, "agent:read")
	consent(canvasConsent, cookie, otherCanvas, true, 404)
	canvasTokens := exchange(consent(canvasConsent, cookie, ownedCanvas, true, 200).Get("code"), verifier, resource, client.ID, 200)
	canvasSession := mcpSession(canvasTokens.AccessToken)
	contextResult := call(canvasSession, "get_project_context", map[string]any{}, false)
	if !bytes.Contains(contextResult, []byte(ownedCanvas)) || bytes.Contains(contextResult, []byte(otherCanvas)) {
		t.Fatal("canvas authorization scope lost")
	}
	// A failure to record external ownership must roll back the accepted run AND River job.
	var jobsBefore int64
	if e = db.ORM.Table("river_job").Where("kind = ?", "opengencanvas.agent.v1").Count(&jobsBefore).Error; e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Exec("CREATE FUNCTION connector_reject_link() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture'; END $$").Error; e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Exec("CREATE TRIGGER connector_reject_link BEFORE INSERT ON agent_external_sessions FOR EACH ROW EXECUTE FUNCTION connector_reject_link()").Error; e != nil {
		t.Fatal(e)
	}
	failing := input
	failing.RequestID = "c06e0000-0000-4000-8000-000000000003"
	call(main, "start_agent_run", failing, true)
	db.ORM.Exec("DROP TRIGGER connector_reject_link ON agent_external_sessions")
	db.ORM.Exec("DROP FUNCTION connector_reject_link()")
	db.ORM.Model(&agent.Run{}).Where("request_id = ?", failing.RequestID).Count(&count)
	if count != 0 {
		t.Fatal("orphan accepted run")
	}
	db.ORM.Table("river_job").Where("kind = ?", "opengencanvas.agent.v1").Count(&count)
	if count != jobsBefore {
		t.Fatal("queue job escaped rollback")
	}
	if e = queue.Start(ctx); e != nil {
		t.Fatal(e)
	}
	defer queue.Stop(context.Background())
	wait := func(status string) connectors.RunResult {
		t.Helper()
		deadline := time.Now().Add(25 * time.Second)
		for time.Now().Before(deadline) {
			var result connectors.RunResult
			_ = json.Unmarshal(call(main, "get_agent_run", map[string]any{"requestId": input.RequestID}, false), &result)
			if result.Run.Status == status {
				return result
			}
			if result.Run.Status == "failed" || result.Run.Status == "blocked" {
				t.Fatal("unexpected failure", result.Run.ErrorCode)
			}
			time.Sleep(80 * time.Millisecond)
		}
		t.Fatal("run wait timed out", status)
		return connectors.RunResult{}
	}
	result := wait("waiting_input")
	if len(result.Interactions) != 1 {
		t.Fatal("missing interaction")
	}
	interaction := result.Interactions[0]
	answer := map[string]any{"interactionId": interaction.ID, "requestId": "c06e0000-0000-4000-8000-000000000004", "expectedRevision": interaction.Revision, "answers": []agent.Answer{{QuestionID: "style", OptionIDs: []string{"minimal"}}}}
	call(other, "answer_agent_question", answer, true)
	call(main, "answer_agent_question", answer, false)
	call(main, "answer_agent_question", answer, false)
	result = wait("succeeded")
	if result.Run.ID != run.ID || len(result.Artifacts) != 1 {
		t.Fatal("run/outputs changed")
	}
	call(main, "get_agent_artifact", map[string]any{"artifactId": result.Artifacts[0].ID}, false)
	call(second, "get_agent_artifact", map[string]any{"artifactId": result.Artifacts[0].ID}, true)
	call(main, "list_agent_sessions", map[string]any{}, false)
	if posts.Load() != 3 {
		t.Fatal("unexpected model requests", posts.Load())
	}
	call(main, "stop_agent_run", map[string]any{"runId": run.ID}, false)
	// External canvas work completes without a page, using the real save contract.
	canvasWriteTokens := exchange(consent(begin(client, "agent:read agent:run"), cookie, ownedCanvas, true, 200).Get("code"), verifier, resource, client.ID, 200)
	canvasWriter := mcpSession(canvasWriteTokens.AccessToken)
	canvasInput := input
	canvasInput.RequestID = "c06e0000-0000-4000-8000-000000000030"
	canvasInput.Text = "连接画布：新增一个文本节点"
	var canvasRun agent.Run
	_ = json.Unmarshal(call(canvasWriter, "start_agent_run", canvasInput, false), &canvasRun)
	waitCanvas := func(status string) connectors.RunResult {
		t.Helper()
		deadline := time.Now().Add(25 * time.Second)
		for time.Now().Before(deadline) {
			var out connectors.RunResult
			_ = json.Unmarshal(call(canvasWriter, "get_agent_run", map[string]any{"runId": canvasRun.ID}, false), &out)
			if out.Run.Status == status {
				return out
			}
			if out.Run.Status == "failed" || out.Run.Status == "blocked" {
				t.Fatal("canvas task failed", out.Run.ErrorCode)
			}
			time.Sleep(80 * time.Millisecond)
		}
		t.Fatal("canvas task wait timed out", status)
		return connectors.RunResult{}
	}
	completed := waitCanvas("succeeded")
	if completed.RequiresOpenPage || completed.Run.ID != canvasRun.ID {
		t.Fatal("external task requires browser confirmation")
	}
	doc, e := canvases.Get(ctx, "connector-test-user", ownedCanvas)
	if e != nil || len(doc.Nodes) != 1 || doc.Nodes[0].Data.Text != "外部 Agent 委托的文本" {
		t.Fatal("external canvas result not saved", e)
	}
	ops, e := s.CanvasOperations(ctx, "connector-test-user", "", canvasRun.SessionID)
	if e != nil || len(ops) != 1 || ops[0].Status != "applied" {
		t.Fatal("external canvas receipt missing", e)
	}
	browserOps, e := s.CanvasOperations(ctx, "connector-test-user", ownedCanvas, "")
	if e != nil || len(browserOps) != 0 {
		t.Fatal("browser attempted to replay server-owned operation", e)
	}
	awaitTerminal := func(session *mcp.ClientSession, id string) connectors.RunResult {
		t.Helper()
		deadline := time.Now().Add(35 * time.Second)
		for time.Now().Before(deadline) {
			var out connectors.RunResult
			_ = json.Unmarshal(call(session, "get_agent_run", map[string]any{"runId": id}, false), &out)
			if out.RequiresOpenPage || out.Run.Status == "waiting_approval" {
				t.Fatal("external task requested browser approval")
			}
			if out.Run.Status == "succeeded" || out.Run.Status == "blocked" || out.Run.Status == "failed" || out.Run.Status == "uncertain" {
				return out
			}
			time.Sleep(80 * time.Millisecond)
		}
		t.Fatal("external run timed out", id)
		return connectors.RunResult{}
	}
	startMedia := func(text string, n int) agent.Run {
		t.Helper()
		in := input
		in.RequestID = fmt.Sprintf("c06e0000-0000-4000-8000-%012d", n)
		in.Text = text
		in.Image = selections["image"]
		in.Video = selections["video"]
		var out agent.Run
		_ = json.Unmarshal(call(canvasWriter, "start_agent_run", in, false), &out)
		return out
	}
	t.Run("account consent and canvas selection", func(t *testing.T) {
		secondCanvas := "c06e0000-0000-4000-8000-000000000022"
		if _, e := canvases.Create(ctx, "connector-test-user", secondCanvas, "第二张%画布"); e != nil {
			t.Fatal(e)
		}
		// Old standalone/fixed-canvas consent never expands on deployment.
		call(main, "get_project_context", map[string]any{"canvasId": ownedCanvas}, true)
		if raw := call(main, "list_canvases", map[string]any{}, false); bytes.Contains(raw, []byte(ownedCanvas)) {
			t.Fatal("legacy standalone grant expanded")
		}
		call(canvasSession, "get_project_context", map[string]any{"canvasId": secondCanvas}, true)
		if raw := call(canvasSession, "list_canvases", map[string]any{}, false); bytes.Contains(raw, []byte(secondCanvas)) || bytes.Contains(raw, []byte(otherCanvas)) {
			t.Fatal("legacy canvas grant expanded")
		}
		accountRequest := begin(client, "agent:read agent:run")
		jsonRequest("POST", "/api/v1/connectors/authorization/"+accountRequest, map[string]any{"approve": true, "accountAccess": true, "canvasId": ownedCanvas}, cookie, true, 400)
		decision := jsonRequest("POST", "/api/v1/connectors/authorization/"+accountRequest, map[string]any{"approve": true, "accountAccess": true}, cookie, true, 200)
		var redirect struct {
			RedirectURL string `json:"redirectUrl"`
		}
		_ = json.Unmarshal(decision.Body.Bytes(), &redirect)
		callback, _ := url.Parse(redirect.RedirectURL)
		accountTokens := exchange(callback.Query().Get("code"), verifier, resource, client.ID, 200)
		account := mcpSession(accountTokens.AccessToken)
		oauth := &connectors.Service{DB: db, PublicURL: accounts.PublicURL}
		g, _, e := oauth.Authenticate(ctx, accountTokens.AccessToken)
		if e != nil || !g.AccountAccess || g.CanvasID != nil || !g.AutomaticExecution {
			t.Fatal("account consent not persisted", e)
		}
		var page connectors.CanvasPage
		_ = json.Unmarshal(call(account, "list_canvases", map[string]any{}, false), &page)
		if len(page.Canvases) != 2 || page.HasMore {
			t.Fatal("account canvas discovery", page)
		}
		for _, row := range page.Canvases {
			if row.ID == otherCanvas {
				t.Fatal("foreign canvas exposed")
			}
			call(account, "get_project_context", map[string]any{"canvasId": row.ID}, false)
		}
		var next connectors.CanvasPage
		_ = json.Unmarshal(call(account, "list_canvases", map[string]any{"offset": 1}, false), &next)
		if len(next.Canvases) != 1 || next.Canvases[0].ID != page.Canvases[1].ID {
			t.Fatal("canvas pagination changed")
		}
		_ = json.Unmarshal(call(account, "list_canvases", map[string]any{"query": "%"}, false), &next)
		if len(next.Canvases) != 1 || next.Canvases[0].ID != secondCanvas {
			t.Fatal("canvas name filter did not escape wildcard")
		}
		call(account, "get_project_context", map[string]any{"canvasId": otherCanvas}, true)
		call(account, "get_project_context", map[string]any{"canvasId": "invalid"}, true)
		call(account, "list_canvases", map[string]any{"offset": -1}, true)
		foreign := input
		foreign.RequestID = "c06e0000-0000-4000-8000-000000000130"
		foreign.CanvasID = &otherCanvas
		call(account, "start_agent_run", foreign, true)
		var count int64
		db.ORM.Model(&agent.Run{}).Where("request_id = ?", foreign.RequestID).Count(&count)
		if count != 0 {
			t.Fatal("foreign canvas created a task")
		}
		start := func(id, canvasID string) (connectors.StartInput, agent.Run) {
			in := input
			in.RequestID, in.Text, in.CanvasID = id, "连接画布：新增一个文本节点", &canvasID
			var run agent.Run
			_ = json.Unmarshal(call(account, "start_agent_run", in, false), &run)
			out := awaitTerminal(account, run.ID)
			if out.Run.Status != "succeeded" || out.CanvasID == nil || *out.CanvasID != canvasID || !strings.Contains(out.OpenURL, "/canvas/"+canvasID) {
				t.Fatal("task target not frozen", mustJSON(out))
			}
			return in, run
		}
		original, first := start("c06e0000-0000-4000-8000-000000000131", ownedCanvas)
		_, _ = start("c06e0000-0000-4000-8000-000000000132", secondCanvas)
		doc, e := canvases.Get(ctx, g.UserID, secondCanvas)
		if e != nil || len(doc.Nodes) != 1 {
			t.Fatal("same authorization did not save second canvas", e)
		}
		changed := original
		changed.CanvasID = &secondCanvas
		call(account, "start_agent_run", changed, true)
		// Switch a continued session, inherit its new canvas, then select standalone.
		continued := original
		continued.RequestID = "c06e0000-0000-4000-8000-000000000133"
		continued.SessionID, continued.ExpectedRevision, continued.CanvasID = first.SessionID, 1, &secondCanvas
		continued.Text = "只回复完成，不修改内容"
		var switched agent.Run
		_ = json.Unmarshal(call(account, "start_agent_run", continued, false), &switched)
		_ = awaitTerminal(account, switched.ID)
		inherited := continued
		inherited.RequestID, inherited.ExpectedRevision, inherited.CanvasID = "c06e0000-0000-4000-8000-000000000134", 2, nil
		var inheritedRun agent.Run
		_ = json.Unmarshal(call(account, "start_agent_run", inherited, false), &inheritedRun)
		inheritedResult := awaitTerminal(account, inheritedRun.ID)
		if inheritedResult.CanvasID == nil || *inheritedResult.CanvasID != secondCanvas {
			t.Fatal("session did not inherit selected canvas")
		}
		standalone := ""
		continued.RequestID, continued.ExpectedRevision, continued.CanvasID = "c06e0000-0000-4000-8000-000000000135", 3, &standalone
		var standaloneRun agent.Run
		_ = json.Unmarshal(call(account, "start_agent_run", continued, false), &standaloneRun)
		if out := awaitTerminal(account, standaloneRun.ID); out.CanvasID != nil || strings.Contains(out.OpenURL, "/canvas/") {
			t.Fatal("explicit standalone selection ignored")
		}
		var replay agent.Run
		_ = json.Unmarshal(call(account, "start_agent_run", inherited, false), &replay)
		if replay.ID != inheritedRun.ID {
			t.Fatal("omitted-target replay changed after switching session")
		}
		var originalResult connectors.RunResult
		_ = json.Unmarshal(call(account, "get_agent_run", map[string]any{"runId": first.ID}, false), &originalResult)
		if originalResult.CanvasID == nil || *originalResult.CanvasID != ownedCanvas || !strings.Contains(originalResult.OpenURL, "/canvas/"+ownedCanvas) {
			t.Fatal("session switch retargeted an older run")
		}
		// Explicit upgrades use the same token, retain read-only permission and
		// reject other accounts, missing CSRF, and failed database writes.
		limited, _, e := oauth.Authenticate(ctx, canvasTokens.AccessToken)
		if e != nil {
			t.Fatal(e)
		}
		path := "/api/v1/connectors/" + limited.ID + "/account-access"
		jsonRequest("POST", path, map[string]any{"accountAccess": true}, "", true, 401)
		jsonRequest("POST", path, map[string]any{"accountAccess": true}, otherCookie, true, 404)
		jsonRequest("POST", path, map[string]any{"accountAccess": true}, cookie, false, 403)
		jsonRequest("POST", path, map[string]any{}, cookie, true, 400)
		if e := db.ORM.Exec("CREATE FUNCTION connector_reject_scope() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture'; END $$").Error; e != nil {
			t.Fatal(e)
		}
		if e := db.ORM.Exec("CREATE TRIGGER connector_reject_scope BEFORE UPDATE OF account_access ON agent_oauth_grants FOR EACH ROW EXECUTE FUNCTION connector_reject_scope()").Error; e != nil {
			t.Fatal(e)
		}
		defer db.ORM.Exec("DROP TRIGGER IF EXISTS connector_reject_scope ON agent_oauth_grants")
		defer func() {
			db.ORM.Exec("DROP TRIGGER IF EXISTS connector_reject_scope ON agent_oauth_grants")
			db.ORM.Exec("DROP FUNCTION IF EXISTS connector_reject_scope()")
		}()
		jsonRequest("POST", path, map[string]any{"accountAccess": true}, cookie, true, 500)
		stillLimited, _, _ := oauth.Authenticate(ctx, canvasTokens.AccessToken)
		if stillLimited.AccountAccess || stillLimited.CanvasID == nil {
			t.Fatal("failed upgrade changed consent")
		}
		if e := db.ORM.Exec("DROP TRIGGER connector_reject_scope ON agent_oauth_grants").Error; e != nil {
			t.Fatal(e)
		}
		jsonRequest("POST", path, map[string]any{"accountAccess": true}, cookie, true, 204)
		upgraded, _, e := oauth.Authenticate(ctx, canvasTokens.AccessToken)
		if e != nil || !upgraded.AccountAccess || upgraded.CanvasID != nil || upgraded.CanRun() || upgraded.AutomaticExecution {
			t.Fatal("upgrade changed execution scopes", e)
		}
		call(canvasSession, "get_project_context", map[string]any{"canvasId": secondCanvas}, false)
		call(canvasSession, "get_project_context", map[string]any{"canvasId": otherCanvas}, true)
		call(canvasSession, "start_agent_run", original, true)
		jsonRequest("POST", path, map[string]any{"accountAccess": true}, cookie, true, 204)
		// Revocation immediately removes account-wide access too.
		jsonRequest("DELETE", "/api/v1/connectors/"+g.ID, map[string]any{}, cookie, true, 204)
		if _, _, e := oauth.Authenticate(ctx, accountTokens.AccessToken); !errors.Is(e, auth.ErrUnauthorized) {
			t.Fatal("revoked account token still valid", e)
		}
		jsonRequest("POST", "/api/v1/connectors/"+g.ID+"/account-access", map[string]any{"accountAccess": true}, cookie, true, 404)
	})
	for i, scenario := range []struct {
		text  string
		count int
	}{{"外部生成图片", 1}, {"外部生成批量图片", 2}, {"外部生成视频", 1}} {
		t.Run(scenario.text, func(t *testing.T) {
			before := mediaPosts.Load()
			r := startMedia(scenario.text, 100+i)
			out := awaitTerminal(canvasWriter, r.ID)
			if out.Run.Status != "succeeded" || len(out.Media) != scenario.count || mediaPosts.Load() != before+int32(scenario.count) {
				t.Fatalf("automatic media did not complete: %s", mustJSON(out))
			}
			for _, item := range out.Media {
				if !item.Saved || item.AssetID == "" || item.NodeID == nil {
					t.Fatal("media not archived and saved", item)
				}
				doc, e := canvases.Get(ctx, "connector-test-user", ownedCanvas)
				if e != nil {
					t.Fatal(e)
				}
				found := false
				for _, n := range doc.Nodes {
					if n.ID == *item.NodeID && n.Data.AssetID == item.AssetID && n.TaskID == *item.TaskID {
						found = true
					}
				}
				if !found {
					t.Fatal("media result missing from authoritative graph")
				}
			}
			_ = awaitTerminal(canvasWriter, r.ID)
			if mediaPosts.Load() != before+int32(scenario.count) {
				t.Fatal("query regenerated media")
			}
		})
	}
	t.Run("external canvas lease conflict", func(t *testing.T) {
		pageID := "c06e0000-0000-4000-8000-000000000050"
		lease, e := canvases.Claim(ctx, "connector-test-user", ownedCanvas, canvas.LeaseInput{SessionID: pageID})
		if e != nil {
			t.Fatal(e)
		}
		defer canvases.Release(ctx, "connector-test-user", ownedCanvas, canvas.Access{SessionID: pageID, Generation: lease.Generation})
		doc, e := canvases.Get(ctx, "connector-test-user", ownedCanvas)
		if e != nil {
			t.Fatal(e)
		}
		before := mediaPosts.Load()
		r := startMedia("外部生成图片", 120)
		out := awaitTerminal(canvasWriter, r.ID)
		if out.Run.Status != "blocked" || out.Run.ErrorCode != "external_canvas_conflict" || mediaPosts.Load() != before {
			t.Fatal("lease conflict was overwritten or billed", mustJSON(out))
		}
		after, e := canvases.Get(ctx, "connector-test-user", ownedCanvas)
		if e != nil || after.Canvas.Revision != doc.Canvas.Revision {
			t.Fatal("conflict partially changed canvas", e)
		}
	})
	t.Run("changed input during generation", func(t *testing.T) {
		holdMedia.Store(true)
		defer holdMedia.Store(false)
		r := startMedia("外部生成图片", 121)
		var target agent.MediaRequest
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			rows, e := s.MediaRequests(ctx, "connector-test-user", r.SessionID)
			if e != nil {
				t.Fatal(e)
			}
			if len(rows) == 1 && rows[0].Generation != nil && rows[0].Generation.Status == "processing" {
				target = rows[0]
				break
			}
			time.Sleep(80 * time.Millisecond)
		}
		if target.CanvasNodeID == nil {
			t.Fatal("generation was not accepted")
		}
		pageID := "c06e0000-0000-4000-8000-000000000051"
		lease, e := canvases.Claim(ctx, "connector-test-user", ownedCanvas, canvas.LeaseInput{SessionID: pageID})
		if e != nil {
			t.Fatal(e)
		}
		doc, e := canvases.Get(ctx, "connector-test-user", ownedCanvas)
		if e != nil {
			t.Fatal(e)
		}
		var data canvas.Data
		for _, n := range doc.Nodes {
			if n.ID == *target.CanvasNodeID {
				data = n.Data
			}
		}
		data.Prompt = "用户在生成期间输入的新提示词"
		access := canvas.Access{SessionID: pageID, Generation: lease.Generation}
		batch := canvas.Batch{Access: access, RequestID: "c06e0000-0000-4000-8000-000000000052", BaseRevision: doc.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: *target.CanvasNodeID, Changes: canvas.NodeChanges{Data: &data}}}}}
		if _, e = canvases.Save(ctx, "connector-test-user", ownedCanvas, batch); e != nil {
			t.Fatal(e)
		}
		if e = canvases.Release(ctx, "connector-test-user", ownedCanvas, access); e != nil {
			t.Fatal(e)
		}
		holdMedia.Store(false)
		out := awaitTerminal(canvasWriter, r.ID)
		if out.Run.Status != "blocked" || out.Run.ErrorCode != "external_canvas_conflict" {
			t.Fatal("new input overwritten", mustJSON(out))
		}
		doc, e = canvases.Get(ctx, "connector-test-user", ownedCanvas)
		if e != nil {
			t.Fatal(e)
		}
		for _, n := range doc.Nodes {
			if n.ID == *target.CanvasNodeID && (n.Data.Prompt != data.Prompt || n.Data.AssetID != "") {
				t.Fatal("new input or result overwritten")
			}
		}
		if len(out.Media) != 1 || out.Media[0].AssetID == "" {
			t.Fatal("archived result was lost")
		}
	})
	t.Run("unknown billable response is never retried", func(t *testing.T) {
		before := mediaPosts.Load()
		r := startMedia("外部生成图片，未知结果", 122)
		out := awaitTerminal(canvasWriter, r.ID)
		if out.Run.Status == "succeeded" || len(out.Media) != 1 || out.Media[0].Status != "uncertain" || mediaPosts.Load() != before+1 {
			t.Fatal("unknown generation was retried or reported complete", mustJSON(out))
		}
		_ = awaitTerminal(canvasWriter, r.ID)
		if mediaPosts.Load() != before+1 {
			t.Fatal("query retried unknown generation")
		}
	})
	t.Run("deleted node stays deleted", func(t *testing.T) {
		holdMedia.Store(true)
		defer holdMedia.Store(false)
		r := startMedia("外部生成图片", 123)
		var target agent.MediaRequest
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			rows, e := s.MediaRequests(ctx, "connector-test-user", r.SessionID)
			if e != nil {
				t.Fatal(e)
			}
			if len(rows) == 1 && rows[0].Generation != nil && rows[0].Generation.Status == "processing" {
				target = rows[0]
				break
			}
			time.Sleep(80 * time.Millisecond)
		}
		if target.CanvasNodeID == nil {
			t.Fatal("media did not start")
		}
		pageID := "c06e0000-0000-4000-8000-000000000053"
		lease, e := canvases.Claim(ctx, "connector-test-user", ownedCanvas, canvas.LeaseInput{SessionID: pageID})
		if e != nil {
			t.Fatal(e)
		}
		doc, e := canvases.Get(ctx, "connector-test-user", ownedCanvas)
		if e != nil {
			t.Fatal(e)
		}
		access := canvas.Access{SessionID: pageID, Generation: lease.Generation}
		if _, e = canvases.Save(ctx, "connector-test-user", ownedCanvas, canvas.Batch{Access: access, RequestID: "c06e0000-0000-4000-8000-000000000054", BaseRevision: doc.Canvas.Revision, Nodes: canvas.NodeBatch{Delete: []string{*target.CanvasNodeID}}}); e != nil {
			t.Fatal(e)
		}
		if e = canvases.Release(ctx, "connector-test-user", ownedCanvas, access); e != nil {
			t.Fatal(e)
		}
		holdMedia.Store(false)
		out := awaitTerminal(canvasWriter, r.ID)
		if out.Run.Status != "blocked" || out.Run.ErrorCode != "external_canvas_conflict" || len(out.Media) != 1 || out.Media[0].AssetID == "" {
			t.Fatal("deleted-node handling lost the archived result", mustJSON(out))
		}
		doc, e = canvases.Get(ctx, "connector-test-user", ownedCanvas)
		if e != nil {
			t.Fatal(e)
		}
		for _, n := range doc.Nodes {
			if n.ID == *target.CanvasNodeID {
				t.Fatal("deleted node was recreated")
			}
		}
	})
	t.Run("web run still requires confirmation", func(t *testing.T) {
		webInput := agent.Input{RequestID: "c06e0000-0000-4000-8000-000000000140", ModelID: model.ID, ModelRevision: "chat-v1:1", Text: "外部生成图片", MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Image: selections["image"]}}
		r, e := s.Accept(ctx, "connector-test-user", webInput)
		if e != nil {
			t.Fatal(e)
		}
		before := mediaPosts.Load()
		deadline := time.Now().Add(15 * time.Second)
		waiting := false
		for time.Now().Before(deadline) {
			detail, e := s.Run(ctx, "connector-test-user", r.ID, false)
			if e != nil {
				t.Fatal(e)
			}
			if detail.Run.Status == "waiting_approval" {
				waiting = true
				break
			}
			time.Sleep(80 * time.Millisecond)
		}
		if !waiting || mediaPosts.Load() != before {
			t.Fatal("web execution policy changed")
		}
		if _, e = s.Stop(ctx, "connector-test-user", r.ID); e != nil {
			t.Fatal(e)
		}
	})
	t.Run("result-save retry does not regenerate", func(t *testing.T) {
		if e := db.ORM.Exec("CREATE SEQUENCE connector_result_attempt").Error; e != nil {
			t.Fatal(e)
		}
		defer db.ORM.Exec("DROP SEQUENCE IF EXISTS connector_result_attempt")
		if e := db.ORM.Exec(`CREATE FUNCTION connector_result_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('connector_result_attempt'); RAISE EXCEPTION 'fixture result save failed'; END $$`).Error; e != nil {
			t.Fatal(e)
		}
		defer db.ORM.Exec("DROP FUNCTION IF EXISTS connector_result_failure()")
		if e := db.ORM.Exec("CREATE TRIGGER connector_result_failure BEFORE INSERT ON canvas_node_assets FOR EACH ROW EXECUTE FUNCTION connector_result_failure()").Error; e != nil {
			t.Fatal(e)
		}
		defer db.ORM.Exec("DROP TRIGGER IF EXISTS connector_result_failure ON canvas_node_assets")
		before := mediaPosts.Load()
		r := startMedia("外部生成图片", 124)
		observed := false
		deadline := time.Now().Add(20 * time.Second)
		for time.Now().Before(deadline) {
			var called bool
			if e := db.ORM.Raw("SELECT is_called FROM connector_result_attempt").Scan(&called).Error; e != nil {
				t.Fatal(e)
			}
			if called {
				observed = true
				break
			}
			time.Sleep(80 * time.Millisecond)
		}
		if !observed {
			t.Fatal("failed result save was not exercised")
		}
		rows, e := s.MediaRequests(ctx, "connector-test-user", r.SessionID)
		if e != nil || len(rows) != 1 || rows[0].Generation == nil || rows[0].Generation.Status != "succeeded" || rows[0].CanvasResultState != "waiting" {
			t.Fatal("failed save was reported as bound", e)
		}
		if e = db.ORM.Exec("DROP TRIGGER connector_result_failure ON canvas_node_assets").Error; e != nil {
			t.Fatal(e)
		}
		out := awaitTerminal(canvasWriter, r.ID)
		if out.Run.Status != "succeeded" || len(out.Media) != 1 || !out.Media[0].Saved || mediaPosts.Load() != before+1 {
			t.Fatal("archival/save retry regenerated or lost result", mustJSON(out))
		}
		var stored agent.Run
		if e = db.ORM.First(&stored, "id = ?", r.ID).Error; e != nil {
			t.Fatal(e)
		}
		var latest int64
		db.ORM.Model(&agent.Event{}).Where("run_id = ?", r.ID).Select("coalesce(max(sequence),0)").Scan(&latest)
		if stored.EventCursor != latest {
			t.Fatal("external execution event cursor regressed")
		}
	})
	// Widening resource scope must not break recovery of already accepted tasks.
	writerGrant, _, e := (&connectors.Service{DB: db, PublicURL: accounts.PublicURL}).Authenticate(ctx, canvasWriteTokens.AccessToken)
	if e != nil {
		t.Fatal(e)
	}
	jsonRequest("POST", "/api/v1/connectors/"+writerGrant.ID+"/account-access", map[string]any{"accountAccess": true}, cookie, true, 204)
	var oldReplay agent.Run
	_ = json.Unmarshal(call(canvasWriter, "start_agent_run", canvasInput, false), &oldReplay)
	if oldReplay.ID != canvasRun.ID {
		t.Fatal("scope upgrade changed an accepted task")
	}
	// Rotation and replay revoke the entire old authorization, including access tokens.
	refresh := url.Values{"grant_type": {"refresh_token"}, "client_id": {client.ID}, "refresh_token": {secondTokens.RefreshToken}, "resource": {resource}}
	rotated := request("POST", "/api/v1/oauth/token", []byte(refresh.Encode()), "", "application/x-www-form-urlencoded", false, 200)
	var newTokens connectors.TokenResponse
	_ = json.Unmarshal(rotated.Body.Bytes(), &newTokens)
	request("POST", "/api/v1/oauth/token", []byte(refresh.Encode()), "", "application/x-www-form-urlencoded", false, 400)
	if _, _, e := (&connectors.Service{DB: db, PublicURL: accounts.PublicURL}).Authenticate(ctx, newTokens.AccessToken); !errors.Is(e, auth.ErrUnauthorized) {
		t.Fatal("refresh replay did not revoke grant", e)
	}
	var listing struct {
		Connections []connectors.Connection `json:"connections"`
	}
	_ = json.Unmarshal(jsonRequest("GET", "/api/v1/connectors", nil, cookie, false, 200).Body.Bytes(), &listing)
	var mainID string
	oauth := &connectors.Service{DB: db, PublicURL: accounts.PublicURL}
	g, _, e := oauth.Authenticate(ctx, token.AccessToken)
	if e != nil {
		t.Fatal(e)
	}
	mainID = g.ID
	jsonRequest("DELETE", "/api/v1/connectors/"+mainID, map[string]any{}, otherCookie, true, 404)
	jsonRequest("DELETE", "/api/v1/connectors/"+mainID, map[string]any{}, cookie, false, 403)
	jsonRequest("DELETE", "/api/v1/connectors/"+mainID, map[string]any{}, cookie, true, 204)
	if _, _, e = oauth.Authenticate(ctx, token.AccessToken); !errors.Is(e, auth.ErrUnauthorized) {
		t.Fatal("access token still valid after revoke", e)
	}
	if strings.Contains(logs.String(), token.AccessToken) || strings.Contains(logs.String(), "connector-private-provider-key") {
		t.Fatal("credentials leaked to logs")
	}
	// Password changes revoke external authorizations in the same account transaction.
	if e = accounts.ChangePassword(ctx, "connector-test-other", "Connector fixture password 123!", "Connector new password 456!"); e != nil {
		t.Fatal(e)
	}
	if _, _, e = oauth.Authenticate(ctx, otherTokens.AccessToken); !errors.Is(e, auth.ErrUnauthorized) {
		t.Fatal("password change left connector active", e)
	}
	if addr := os.Getenv("CONNECTOR_UI_FIXTURE_ADDR"); addr != "" {
		listener, e := net.Listen("tcp", addr)
		if e != nil {
			t.Fatal(e)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("connector browser fixture ready")
		<-ctx.Done()
	}
}
