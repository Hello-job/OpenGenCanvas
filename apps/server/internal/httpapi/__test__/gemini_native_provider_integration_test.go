package httpapitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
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
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

// This opt-in test charges the configured supplier once. Normal test runs never
// read the source connection or call a supplier. The exclusive marker survives
// test failures and prevents rerunning an unknown billable result.
func TestGeminiNativeProviderIntegration(t *testing.T) {
	if os.Getenv("APIMART_NATIVE_ONE_SHOT_APPROVAL") != "one-request-4096-tokens" {
		t.Skip("explicit one-request paid-provider approval required")
	}
	u, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_native_provider_") {
		t.Fatal("isolated provider-test database required")
	}
	reportDir := os.Getenv("NATIVE_PROVIDER_REPORT_DIR")
	if !filepath.IsAbs(reportDir) {
		t.Fatal("absolute report directory required")
	}
	marker := filepath.Join(reportDir, "one-post.json")
	if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("provider attempt already recorded; no repeat allowed")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	writeReport := func(name string, value any) {
		t.Helper()
		data, err := json.MarshalIndent(value, "", "  ")
		if err != nil {
			t.Errorf("encode native report: %v", err)
			return
		}
		if err := os.WriteFile(filepath.Join(reportDir, name), data, 0600); err != nil {
			t.Errorf("persist native report: %v", err)
		}
	}
	// Source storage is read-only here. No source configuration, canvas or task
	// is modified; credentials are only copied into a randomly encrypted test DB.
	source, err := database.Open(ctx, os.Getenv("NATIVE_PROVIDER_SOURCE_DATABASE_URL"))
	must(err)
	defer source.Close()
	sourceModels, err := storefront.New(source.ORM, os.Getenv("MODEL_ENCRYPTION_KEY"))
	must(err)
	var original models.Published
	must(source.ORM.Where("enabled AND archived_at IS NULL AND upstream_model = ?", "gemini-4-argon").First(&original).Error)
	var config models.ChatConfig
	if original.ChatConfigJSON == nil {
		t.Fatal("native model configuration missing")
	}
	must(json.Unmarshal([]byte(*original.ChatConfigJSON), &config))
	if config.CompatibilityProfile != "gemini-native-v1" || !config.SupportsVideos {
		t.Fatal("source native capability is not enabled")
	}
	connection, err := sourceModels.RuntimeConnection(ctx, original.ConnectionID)
	must(err)
	base, err := url.Parse(connection.BaseURL)
	if err != nil || base.Scheme != "https" || base.Host != "api.apimart.ai" || connection.APIKey == "" {
		t.Fatal("expected the existing public APIMart connection")
	}
	video, err := os.ReadFile(os.Getenv("NATIVE_PROVIDER_VIDEO"))
	must(err)
	if len(video) < 1 || len(video) > 1024*1024 {
		t.Fatal("small synthetic fixture required")
	}
	db, err := database.Open(ctx, os.Getenv("TEST_DATABASE_URL"))
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	key := make([]byte, 32)
	_, err = rand.Read(key)
	must(err)
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(key))
	must(err)
	enabled, output := true, 4096
	config.MaxOutputTokens = &output
	headers := []models.HeaderInput{}
	for name, value := range connection.Headers {
		headers = append(headers, models.HeaderInput{Name: name, Value: value})
	}
	conn, err := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Approved single APIMart test", Provider: "openai-compatible", BaseURL: connection.BaseURL, APIKey: connection.APIKey, Enabled: &enabled, Headers: &headers, RequestTimeoutSeconds: &connection.RequestTimeoutSeconds})
	must(err)
	model, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: models.ChatTemplateID, Name: "Approved native Gemini", Enabled: &enabled, UpstreamModel: original.UpstreamModel, ChatConfig: &config})
	must(err)
	uid := func(n int) string { return fmt.Sprintf("fa000000-0000-4000-8000-%012d", n) }
	user := "native-provider-synthetic-user"
	password := "Native fixture only 123!"
	hashed, err := auth.HashPassword(password)
	must(err)
	must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: hashed, Role: "user"}).Error)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3142", nil)
	_, token, err := accounts.Login(ctx, user+"@example.test", password)
	must(err)
	local, err := storage.NewLocal(t.TempDir())
	must(err)
	info, err := local.PutVideo(uid(1), video)
	must(err)
	asset := assets.Asset{ID: uid(1), UserID: user, StorageBackend: "local", StorageKey: uid(1), ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
	must(db.ORM.Table("video_assets").Create(&asset).Error)
	canvases := canvas.New(db.ORM)
	media := generation.New(db, ms, nil, local)
	media.Canvases = canvases
	runtime, err := filepath.Abs("../../../../agent-runtime/dist/index.js")
	must(err)
	service, err := agent.New(db, ms, "node", runtime, os.Getenv("OUTBOUND_DNS_URL"))
	must(err)
	// Resolve/pin public DNS and verify TLS with a non-billable, credential-free
	// request before consuming the one allowed inference attempt.
	preflight, err := http.NewRequestWithContext(ctx, http.MethodGet, base.Scheme+"://"+base.Host+"/", nil)
	must(err)
	probe, err := service.Client.Do(preflight)
	must(err)
	probe.Body.Close()
	service.Media = media
	canvases.ScriptResult = service.ResolveScriptResult
	realTransport := service.Client.Transport
	var posts atomic.Int32
	service.Client.Transport = imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != http.MethodPost || req.URL.Host != "api.apimart.ai" || req.URL.Path != "/v1beta/models/gemini-4-argon:generateContent" || req.GetBody != nil {
			return nil, errors.New("unexpected provider request blocked")
		}
		payload, err := io.ReadAll(req.Body)
		if err != nil {
			return nil, err
		}
		var body struct {
			GenerationConfig struct {
				MaxOutputTokens int `json:"maxOutputTokens"`
			} `json:"generationConfig"`
		}
		if json.Unmarshal(payload, &body) != nil || body.GenerationConfig.MaxOutputTokens != 4096 || !bytes.Contains(payload, []byte(base64.StdEncoding.EncodeToString(video))) {
			return nil, errors.New("native request budget or original video mismatch")
		}
		req.Body = io.NopCloser(bytes.NewReader(payload))
		if posts.Add(1) != 1 {
			return nil, errors.New("second provider request blocked")
		}
		f, err := os.OpenFile(marker, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return nil, errors.New("provider attempt already recorded")
		}
		intent, _ := json.Marshal(map[string]any{"time": time.Now().UTC(), "endpoint": req.URL.String(), "maxOutputTokens": 4096, "videoSHA256": fmt.Sprintf("%x", sha256.Sum256(video)), "videoBytes": len(video)})
		if _, err = f.Write(intent); err != nil {
			f.Close()
			return nil, errors.New("could not persist provider attempt")
		}
		if err = f.Sync(); err != nil {
			f.Close()
			return nil, errors.New("could not sync provider attempt")
		}
		f.Close()
		response, err := realTransport.RoundTrip(req)
		if err != nil {
			writeReport("provider-status.json", map[string]any{"networkError": true, "automaticRetry": false})
			return nil, err
		}
		data, readErr := io.ReadAll(io.LimitReader(response.Body, 8*1024*1024+1))
		response.Body.Close()
		if readErr != nil || len(data) > 8*1024*1024 {
			return nil, errors.New("provider response incomplete")
		}
		var native map[string]json.RawMessage
		_ = json.Unmarshal(data, &native)
		// Only public native output and usage are retained; never thought parts,
		// request headers, credentials or the base64 request payload.
		var candidates []struct {
			FinishReason string `json:"finishReason"`
			Content      struct {
				Parts []struct {
					Text    string `json:"text"`
					Thought bool   `json:"thought"`
				} `json:"parts"`
			} `json:"content"`
		}
		_ = json.Unmarshal(native["candidates"], &candidates)
		public := []string{}
		finishes := []string{}
		for _, c := range candidates {
			finishes = append(finishes, c.FinishReason)
			for _, p := range c.Content.Parts {
				if !p.Thought {
					public = append(public, p.Text)
				}
			}
		}
		safeError := strings.ReplaceAll(string(native["error"]), connection.APIKey, "[redacted]")
		writeReport("provider-status.json", map[string]any{"status": response.StatusCode, "usageMetadata": native["usageMetadata"], "finishReasons": finishes, "publicText": public, "error": safeError})
		response.Body = io.NopCloser(bytes.NewReader(data))
		return response, nil
	})
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	must(err)
	service.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	canvasapi.Register(router, accounts, canvases)
	agentapi.Register(router, accounts, service)
	request := func(method, path string, body any, want int) []byte {
		t.Helper()
		data, err := json.Marshal(body)
		must(err)
		req := httptest.NewRequest(method, path, bytes.NewReader(data))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s: got %d want %d: %s", path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	cid, nid, page := uid(2), uid(3), uid(4)
	basePath := "/api/v1/canvases/" + cid
	request("PUT", basePath, map[string]string{"name": "单次原生供应商验收"}, 201)
	var lease canvas.Lease
	must(json.Unmarshal(request("POST", basePath+"/lease", canvas.LeaseInput{SessionID: page}, 200), &lease))
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	mode, revision, requestID := "full", "chat-v1:1", uid(5)
	doc := &canvas.ScriptDocument{SchemaVersion: 1, Revision: 1, Brief: "根据源视频的实际画面、音轨与时间顺序生成分镜。保持实际内容，不扩展人物或剧情。听到什么声音就如实描述，没有对白时对白留空。来源起止秒数必须对应实际视频片段。", Assets: []canvas.ScriptAsset{}, Shots: []canvas.ScriptShot{{ID: uid(6), Duration: 2, AssetIDs: []string{}}}, Draft: &canvas.ScriptDraftRequest{ProtocolVersion: 2, RequestID: requestID, ModelID: model.ID, ModelRevision: revision, Mode: &mode, VideoUnderstanding: "native", Text: "脚本任务：full", BaseRevision: 1}}
	node := canvas.Node{ID: nid, Type: "script", SchemaVersion: 1, Name: "原生验收", Size: canvas.Size{Width: 860, Height: 420}, Data: canvas.Data{Script: doc}}
	videoNode := canvas.Node{ID: uid(7), Type: "video", SchemaVersion: 1, Name: "合成参考", Size: canvas.Size{Width: 360, Height: 280}, Data: canvas.Data{AssetID: asset.ID}}
	request("POST", basePath+"/batch", canvas.Batch{Access: access, RequestID: uid(8), Nodes: canvas.NodeBatch{Create: []canvas.Node{node, videoNode}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: uid(9), Source: videoNode.ID, Target: nid, SourcePort: "video", TargetPort: "reference-video"}}}}, 200)
	input := agent.Input{RequestID: requestID, ModelID: model.ID, ModelRevision: revision, Script: &agent.ScriptInput{CanvasID: cid, NodeID: nid, CanvasRevision: 1, ScriptRevision: 1, SessionID: page, LeaseGeneration: lease.Generation, Mode: mode, VideoUnderstanding: "native"}}
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, 202), &run))
	must(queue.Start(ctx))
	defer queue.Stop(context.Background())
	for {
		detail, err := service.Run(ctx, user, run.ID, false)
		must(err)
		if detail.Run.Status == "succeeded" {
			break
		}
		if detail.Run.Status != "queued" && detail.Run.Status != "running" {
			writeReport("run-status.json", map[string]any{"status": detail.Run.Status, "errorCode": detail.Run.ErrorCode, "posts": posts.Load()})
			t.Fatalf("native run %s: %s (posts=%d); no retry", detail.Run.Status, detail.Run.ErrorCode, posts.Load())
		}
		select {
		case <-ctx.Done():
			t.Fatal("native test timed out; no retry")
		case <-time.After(500 * time.Millisecond):
		}
	}
	var preview agent.ScriptPreview
	must(json.Unmarshal(request("GET", "/api/v1/agent/requests/"+requestID+"/script-preview", nil, 200), &preview))
	writeReport("script-preview.json", preview.Script)
	request("POST", basePath+"/batch", canvas.Batch{Access: access, RequestID: uid(10), BaseRevision: 1, ScriptApply: &canvas.ScriptApply{NodeID: nid, RequestID: requestID}, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: preview.Script}}}}}}, 200)
	saved, err := canvases.Get(ctx, user, cid)
	must(err)
	timed, audible := 0, false
	for _, shot := range preview.Script.Shots {
		if shot.SourceVideoNodeID == videoNode.ID && shot.SourceStart != nil && shot.SourceEnd != nil && *shot.SourceStart >= 0 && *shot.SourceEnd <= 2.1 {
			timed++
		}
		audible = audible || strings.TrimSpace(shot.Sound+shot.SFX+shot.BGM) != ""
	}
	writeReport("run-status.json", map[string]any{"status": "succeeded", "posts": posts.Load(), "shots": len(preview.Script.Shots), "timedShots": timed, "hasSound": audible, "savedCanvasRevision": saved.Canvas.Revision, "savedAfterRealPreview": true})
	if posts.Load() != 1 || timed == 0 || !audible || saved.Canvas.Revision != 2 {
		t.Fatal("real provider timeline/audio/save verification incomplete")
	}
	t.Logf("Real APIMart native request: posts=%d shots=%d timed=%d sound=%t savedRevision=%d", posts.Load(), len(preview.Script.Shots), timed, audible, saved.Canvas.Revision)
}
