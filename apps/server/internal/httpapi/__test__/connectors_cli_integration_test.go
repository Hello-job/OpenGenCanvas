package httpapitest

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/connectors"
	"opengencanvas.local/server/internal/httpapi"
	connectorsapi "opengencanvas.local/server/internal/httpapi/connectors"
)

func verifyAgentCLI(
	t *testing.T, binary string, service *agent.Service, cookie, modelID string, releaseCLIStream chan<- struct{},
) {
	server := httptest.NewUnstartedServer(nil)
	origin := "http://" + server.Listener.Addr().String()
	accounts := auth.New(service.DB.ORM, origin, nil)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	connectorsapi.Register(router, accounts, service)
	probe := cliStreamProbe{reopened: make(chan string, 1)}
	server.Config.Handler = probe.handler(router)
	server.Start()
	defer server.Close()

	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	const ownID = "c06e0000-0000-4000-8000-000000000111"
	const otherID = "c06e0000-0000-4000-8000-000000000112"
	if _, e := service.Media.Canvases.Create(ctx, "connector-test-user", ownID, "CLI owned canvas"); e != nil {
		t.Fatal(e)
	}
	if _, e := service.Media.Canvases.Create(ctx, "connector-test-other", otherID, "CLI private canvas"); e != nil {
		t.Fatal(e)
	}
	config := filepath.Join(t.TempDir(), "credentials")
	command := agentCLICommand(ctx, binary, origin, config)
	loginAgentCLI(t, command("login"), origin, cookie)
	models, _ := callAgentCLI(t, command("models"), "", "")
	if !strings.Contains(string(models), modelID) {
		t.Fatal("CLI model catalog does not include fixture model")
	}
	canvases, _ := callAgentCLI(t, command("canvases", "--query", "CLI"), "", "")
	if !strings.Contains(string(canvases), ownID) || strings.Contains(string(canvases), otherID) {
		t.Fatal("CLI canvas list does not respect ownership")
	}

	const requestID = "c06e0000-0000-4000-8000-000000000113"
	args := []string{"run", "--request-id", requestID, "--model", modelID, "--model-revision", "chat-v1:1", "-"}
	const prompt = "写一个简短创作草稿"
	raw, diag := callAgentCLI(t, command(args...), prompt, "")
	run := decodeAgentCLI[agent.Run](t, raw)
	if run.ID == "" || run.RequestID != requestID || !strings.Contains(diag, requestID) {
		t.Fatal("CLI did not return an accepted run and request ID")
	}
	var stored agent.Run
	if e := service.DB.ORM.WithContext(ctx).First(&stored, "id = ?", run.ID).Error; e != nil {
		t.Fatal(e)
	}
	if stored.ExecutionSource != "connector" {
		t.Fatal("CLI run was not persisted as a connector run")
	}
	repeated, _ := callAgentCLI(t, command(args...), prompt, "")
	if decodeAgentCLI[agent.Run](t, repeated).ID != run.ID {
		t.Fatal("same CLI request ID created another run")
	}
	callAgentCLI(t, command(args...), "different prompt", agent.ErrConflict.Error())
	pending, _ := callAgentCLI(t, command("status", "--wait", "--request-id", requestID), "", "waiting_input")
	waiting := decodeAgentCLI[connectors.RunResult](t, pending)
	if waiting.Run.ID != run.ID || len(waiting.Interactions) != 1 {
		t.Fatal("could not recover the original run or its pending question")
	}
	question := waiting.Interactions[0]
	answer := mustJSON(map[string]any{
		"requestId":        "c06e0000-0000-4000-8000-000000000114",
		"interactionId":    question.ID,
		"expectedRevision": question.Revision,
		"answers":          []agent.Answer{{QuestionID: "style", OptionIDs: []string{"minimal"}}},
	})
	callAgentCLI(t, command("answer"), answer, "")
	finished, _ := callAgentCLI(t, command("status", "--wait", run.ID), "", "")
	result := decodeAgentCLI[connectors.RunResult](t, finished)
	if result.Run.Status != "succeeded" || len(result.Artifacts) != 1 {
		t.Fatal("CLI wait did not return the completed run with its artifact")
	}
	callAgentCLI(t, command("artifact", result.Artifacts[0].ID), "", "")
	sessions, _ := callAgentCLI(t, command("sessions"), "", "")
	if !strings.Contains(string(sessions), run.SessionID) {
		t.Fatal("session is missing from the CLI connection")
	}
	verifyInteractiveCLI(t, ctx, command, service)
	verifyStreamingCLI(t, ctx, command(), service, releaseCLIStream, &probe)

	readOnlyConfig := filepath.Join(t.TempDir(), "credentials")
	loginReadOnly := agentCLICommand(ctx, binary, origin, readOnlyConfig)
	loginAgentCLI(t, loginReadOnly("login", "--read-only"), origin, cookie)
	callAgentCLI(t, loginReadOnly("models"), "", "")
	callAgentCLI(t, loginReadOnly("run", "write on a read-only connection"), "", "connector_read_only")
	callAgentCLI(t, loginReadOnly("status", run.ID), "", "connector_not_found")
	verifyStreamAccess(t, origin, requestID, cookie, config, readOnlyConfig)
	callAgentCLI(t, loginReadOnly("logout"), "", "")

	// Force local expiry, then verify refresh retained the original authorization and its run.
	previous := expireAgentCLIAccess(t, config)
	callAgentCLI(t, command("status", run.ID), "", "")
	current := expireAgentCLIAccess(t, config)
	if current.RefreshToken == previous.RefreshToken {
		t.Fatal("CLI did not persist the rotated refresh token")
	}
	secondInput := mustJSON(connectors.StartInput{
		RequestID: "c06e0000-0000-4000-8000-000000000115", Text: prompt,
		ModelID: modelID, ModelRevision: "chat-v1:1",
	})
	second, _ := callAgentCLI(t, command("run", "--wait", "--input"), secondInput, "waiting_input")
	pendingRun := decodeAgentCLI[connectors.RunResult](t, second)
	if pendingRun.Run.ID == run.ID || pendingRun.Run.Status != "waiting_input" {
		t.Fatal("CLI did not wait for the second run's question")
	}
	stopped, _ := callAgentCLI(t, command("stop", pendingRun.Run.ID), "", "")
	if !decodeAgentCLI[agent.Run](t, stopped).StopRequested {
		t.Fatal("CLI did not stop the pending run")
	}
	callAgentCLI(t, command("logout"), "", "")
	callAgentCLI(t, command("models"), "", "login first")
	oauth := &connectors.Service{DB: service.DB, PublicURL: origin}
	if _, _, e := oauth.Authenticate(ctx, current.AccessToken); e == nil {
		t.Fatal("the server still accepted a token after CLI logout")
	}
}

func verifyInteractiveCLI(
	t *testing.T, ctx context.Context, command func(...string) *exec.Cmd, service *agent.Service,
) {
	t.Helper()
	runs := service.DB.ORM.WithContext(ctx).Model(&agent.Run{}).
		Where("user_id = ? AND execution_source = ?", "connector-test-user", "connector")
	var before int64
	if e := runs.Count(&before).Error; e != nil {
		t.Fatal(e)
	}
	const followup = "终端验收：复述上轮主题\n"
	conversation, _ := callAgentCLI(t, command(),
		"终端验收：记住主题是春日花园\n1\n"+followup+"/new\n"+followup+"/exit\n", "")
	output := string(conversation)
	for _, expected := range []string{"OpenGenCanvas Agent", "选择风格", "上轮主题是春日花园。", "这个会话没有上轮主题。"} {
		if !strings.Contains(output, expected) {
			t.Fatalf("terminal output missing %q:\n%s", expected, output)
		}
	}
	separate, _ := callAgentCLI(t, command("chat"), followup+"/exit\n", "")
	if !strings.Contains(string(separate), "这个会话没有上轮主题。") {
		t.Fatalf("another CLI launch did not start a new conversation:\n%s", separate)
	}
	var created []agent.Run
	if e := runs.Order("created_at,id").Offset(int(before)).Find(&created).Error; e != nil {
		t.Fatal(e)
	}
	if len(created) != 4 || created[0].Turn != 1 || created[1].Turn != 2 ||
		created[0].SessionID != created[1].SessionID || created[2].Turn != 1 || created[3].Turn != 1 ||
		created[2].SessionID == created[0].SessionID || created[3].SessionID == created[0].SessionID ||
		created[2].SessionID == created[3].SessionID {
		t.Fatal("terminal turns were not persisted in three distinct conversations", len(created))
	}
}

const (
	cliStreamPrompt = "终端验收：流式输出"
	cliStreamFirst  = "先看到这一段"
	cliStreamLast   = "，再看到这一段。"
	cliHiddenText   = "connector-private-stream-reasoning"
)

func cliStreamProvider(ctx context.Context, release <-chan struct{}) *http.Response {
	reader, writer := io.Pipe()
	go func() {
		defer writer.Close()
		chunk := func(delta map[string]any, finish any) string {
			return "data: " + mustJSON(map[string]any{
				"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": finish}},
				"usage":   map[string]int{"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30},
			}) + "\n\n"
		}
		if _, e := io.WriteString(writer, chunk(map[string]any{"content": cliStreamFirst}, nil)); e != nil {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-release:
		}
		io.WriteString(writer, chunk(map[string]any{"content": cliStreamLast, "reasoning_content": cliHiddenText}, nil)+
			chunk(map[string]any{}, "stop")+"data: [DONE]\n\n")
	}()
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
		Body:       reader,
	}
}

func verifyStreamingCLI(
	t *testing.T, ctx context.Context, cmd *exec.Cmd, service *agent.Service, release chan<- struct{},
	probe *cliStreamProbe,
) {
	t.Helper()
	probe.active.Store(true)
	defer probe.active.Store(false)
	releaseUpstream := sync.OnceFunc(func() { close(release) })
	defer releaseUpstream()
	stdout, e := cmd.StdoutPipe()
	if e != nil {
		t.Fatal(e)
	}
	cmd.Stdin = strings.NewReader(cliStreamPrompt + "\n/status\n/exit\n")
	var diagnostics bytes.Buffer
	cmd.Stderr = &diagnostics
	if e := cmd.Start(); e != nil {
		t.Fatal(e)
	}
	defer func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()
	deadline := time.AfterFunc(12*time.Second, func() { cmd.Process.Kill() })
	defer deadline.Stop()
	var output bytes.Buffer
	reader := bufio.NewReader(stdout)
	for !bytes.HasSuffix(output.Bytes(), []byte(cliStreamFirst)) {
		value, e := reader.ReadByte()
		if e != nil {
			t.Fatalf("terminal never printed the first chunk while the upstream was open: %v\n%s", e, output.String())
		}
		output.WriteByte(value)
	}
	var running int64
	count := service.DB.ORM.WithContext(ctx).Model(&agent.Run{}).
		Where("user_id = ? AND execution_source = ? AND status = ?", "connector-test-user", "connector", "running").
		Count(&running)
	if count.Error != nil || running != 1 {
		t.Fatalf("expected the CLI to show text with one unfinished run, got %d (%v)", running, count.Error)
	}
	select {
	case cursor := <-probe.reopened:
		if cursor == "" || cursor == "0" {
			t.Fatal("CLI reconnected without its consumed SSE cursor")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("CLI did not reconnect after the first text event was flushed")
	}
	if probe.statusReads.Load() != 0 {
		t.Fatal("CLI polled task status before the upstream finished")
	}
	releaseUpstream()
	if _, e := io.Copy(&output, reader); e != nil {
		t.Fatal(e)
	}
	if e := cmd.Wait(); e != nil {
		t.Fatalf("streaming CLI: %v\n%s", e, diagnostics.String())
	}
	result := output.String()
	if strings.Count(result, cliStreamFirst) != 1 || !strings.Contains(result, cliStreamFirst+cliStreamLast) ||
		!strings.Contains(result, "succeeded") || strings.Contains(result, cliHiddenText) {
		t.Fatalf("unexpected CLI streaming transcript:\n%s", result)
	}
	if got := probe.statusReads.Load(); got != 2 {
		t.Fatalf("expected one final status read and one explicit /status read, got %d", got)
	}
}

type cliStreamProbe struct {
	active      atomic.Bool
	connections atomic.Int32
	statusReads atomic.Int32
	reopened    chan string
}

func (p *cliStreamProbe) handler(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !p.active.Load() {
			next.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/api/v1/mcp" && r.Method == http.MethodPost {
			body, e := io.ReadAll(r.Body)
			if e != nil {
				http.Error(w, "cannot read fixture request", http.StatusBadRequest)
				return
			}
			r.Body.Close()
			r.Body = io.NopCloser(bytes.NewReader(body))
			if bytes.Contains(body, []byte(`"get_agent_run"`)) {
				p.statusReads.Add(1)
			}
		}
		if strings.HasPrefix(r.URL.Path, "/api/v1/connectors/runs/") {
			switch p.connections.Add(1) {
			case 1:
				ctx, cancel := context.WithCancel(r.Context())
				defer cancel()
				w = &disconnectCLIStream{ResponseWriter: w, cancel: cancel}
				r = r.WithContext(ctx)
			case 2:
				p.reopened <- r.Header.Get("Last-Event-ID")
			}
		}
		next.ServeHTTP(w, r)
	})
}

type disconnectCLIStream struct {
	http.ResponseWriter
	cancel context.CancelFunc
	text   bool
}

func (w *disconnectCLIStream) Write(data []byte) (int, error) {
	w.text = w.text || bytes.Contains(data, []byte("event: text_delta\n"))
	return w.ResponseWriter.Write(data)
}

func (w *disconnectCLIStream) Flush() {
	w.ResponseWriter.(http.Flusher).Flush()
	if w.text {
		w.cancel()
	}
}

func verifyStreamAccess(t *testing.T, origin, requestID, cookie, ownerConfig, otherConfig string) {
	t.Helper()
	_, ownerCredentials := agentCLICredentialFile(t, ownerConfig)
	_, otherCredentials := agentCLICredentialFile(t, otherConfig)
	owner := decodeAgentCLI[cliTestTokens](t, ownerCredentials).AccessToken
	other := decodeAgentCLI[cliTestTokens](t, otherCredentials).AccessToken
	client := &http.Client{Timeout: 5 * time.Second}
	for _, tc := range []struct {
		token, cursor string
		want          int
	}{
		{want: http.StatusUnauthorized},
		{token: other, want: http.StatusNotFound},
		{token: owner, cursor: "-1", want: http.StatusBadRequest},
		{token: owner, cursor: "9999999", want: http.StatusConflict},
	} {
		req, e := http.NewRequest(http.MethodGet, origin+"/api/v1/connectors/runs/"+requestID+"/stream", nil)
		if e != nil {
			t.Fatal(e)
		}
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		if tc.token != "" {
			req.Header.Set("Authorization", "Bearer "+tc.token)
		}
		if tc.cursor != "" {
			req.Header.Set("Last-Event-ID", tc.cursor)
		}
		response, e := client.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		response.Body.Close()
		if response.StatusCode != tc.want {
			t.Fatalf("stream access returned HTTP %d, want %d", response.StatusCode, tc.want)
		}
	}
}

func agentCLICommand(ctx context.Context, binary, origin, config string) func(...string) *exec.Cmd {
	return func(args ...string) *exec.Cmd {
		cmd := exec.CommandContext(ctx, binary, args...)
		cmd.Env = append(os.Environ(), "OPENGENCANVAS_URL="+origin, "OPENGENCANVAS_AGENT_CONFIG_DIR="+config)
		return cmd
	}
}

func loginAgentCLI(t *testing.T, cmd *exec.Cmd, origin, cookie string) {
	t.Helper()
	stderr, e := cmd.StderrPipe()
	if e != nil {
		t.Fatal(e)
	}
	if e := cmd.Start(); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	})
	output := bufio.NewScanner(stderr)
	if !output.Scan() {
		t.Fatal("CLI login produced no diagnostics")
	}
	instructions := output.Text()
	if !output.Scan() || !strings.HasPrefix(output.Text(), origin+"/api/v1/oauth/authorize?") {
		t.Fatal("CLI login did not print the authorization URL", instructions)
	}
	loginURL := output.Text()
	client := &http.Client{
		Timeout:       5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	started, e := client.Get(loginURL)
	if e != nil {
		t.Fatal(e)
	}
	started.Body.Close()
	location, e := started.Location()
	if e != nil || started.StatusCode != http.StatusFound || location.Query().Get("request") == "" {
		t.Fatalf("authorization did not reach formal consent (HTTP %d)", started.StatusCode)
	}
	path := origin + "/api/v1/connectors/authorization/" + location.Query().Get("request")
	req, e := http.NewRequest(http.MethodPost, path, strings.NewReader(`{"approve":true,"accountAccess":true}`))
	if e != nil {
		t.Fatal(e)
	}
	req.Header.Set("Origin", origin)
	req.Header.Set("X-OpenGenCanvas-Request", "1")
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
	consent, e := client.Do(req)
	if e != nil {
		t.Fatal(e)
	}
	defer consent.Body.Close()
	var response struct{ RedirectURL string }
	if consent.StatusCode != http.StatusOK || json.NewDecoder(consent.Body).Decode(&response) != nil {
		t.Fatalf("consent failed (HTTP %d)", consent.StatusCode)
	}
	callback, e := url.Parse(response.RedirectURL)
	if e != nil || callback.Hostname() != "127.0.0.1" {
		t.Fatal("consent did not redirect to the CLI listener")
	}
	for _, field := range []string{"state", "iss"} {
		wrong := *callback
		query := wrong.Query()
		query.Set(field, "incorrect")
		wrong.RawQuery = query.Encode()
		requestAgentCLICallback(t, client, wrong.String(), http.StatusBadRequest)
	}
	requestAgentCLICallback(t, client, callback.String(), http.StatusOK)
	for output.Scan() {
		t.Log(output.Text())
	}
	if e := cmd.Wait(); e != nil {
		t.Fatal("CLI OAuth login failed", e)
	}
}

func requestAgentCLICallback(t *testing.T, client *http.Client, rawURL string, expected int) {
	t.Helper()
	response, e := client.Get(rawURL)
	if e != nil {
		t.Fatal("could not reach CLI callback")
	}
	response.Body.Close()
	if response.StatusCode != expected {
		t.Fatalf("CLI callback returned HTTP %d, want %d", response.StatusCode, expected)
	}
}

func callAgentCLI(t *testing.T, cmd *exec.Cmd, input, wantError string) ([]byte, string) {
	t.Helper()
	var diagnostics bytes.Buffer
	cmd.Stdin = strings.NewReader(input)
	cmd.Stderr = &diagnostics
	out, e := cmd.Output()
	if wantError == "" && e != nil ||
		wantError != "" && (e == nil || !strings.Contains(diagnostics.String(), wantError)) {
		t.Fatalf("opengencanvas-agent %v: want error %q, got %v\n%s", cmd.Args[1:], wantError, e, diagnostics.String())
	}
	return out, diagnostics.String()
}

func decodeAgentCLI[T any](t *testing.T, raw []byte) T {
	t.Helper()
	var value T
	if e := json.Unmarshal(raw, &value); e != nil {
		t.Fatal("CLI did not return valid JSON", e)
	}
	return value
}

type cliTestTokens struct {
	AccessToken  string `json:"accessToken"`
	RefreshToken string `json:"refreshToken"`
}

func expireAgentCLIAccess(t *testing.T, config string) cliTestTokens {
	t.Helper()
	path, raw := agentCLICredentialFile(t, config)
	values := decodeAgentCLI[map[string]any](t, raw)
	values["expiresAt"] = time.Now().Add(-time.Minute)
	if e := os.WriteFile(path, mustJSONBytes(values), 0600); e != nil {
		t.Fatal(e)
	}
	return decodeAgentCLI[cliTestTokens](t, raw)
}

func agentCLICredentialFile(t *testing.T, config string) (string, []byte) {
	t.Helper()
	paths, e := filepath.Glob(filepath.Join(config, "*.json"))
	if e != nil || len(paths) != 1 {
		t.Fatal("CLI did not persist exactly one credential file")
	}
	path := paths[0]
	info, e := os.Stat(path)
	if e != nil || info.Mode().Perm() != 0600 {
		t.Fatal("CLI credential file is missing or does not have mode 0600")
	}
	raw, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	return path, raw
}
