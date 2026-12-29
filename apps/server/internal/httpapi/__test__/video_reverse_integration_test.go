package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/teams"
)

// Exercises the actual route, scope locks, River worker, sealed Gemini dispatch and result projection.
func TestVideoReverseHTTP(t *testing.T) {
	ctx := context.Background()
	user := "reverse-http"
	id := func(n int) string { return fmt.Sprintf("f8a00000-0000-4000-8000-%012d", n) }
	var calls atomic.Int32
	var wantBytes []byte
	provider := func(_ *database.DB) *http.Client {
		return &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
			b, e := io.ReadAll(req.Body)
			if e != nil {
				return nil, e
			}
			var body struct {
				Contents []struct {
					Parts []struct {
						Inline struct {
							MIME string `json:"mimeType"`
							Data string `json:"data"`
						} `json:"inlineData"`
					} `json:"parts"`
				} `json:"contents"`
				Tools json.RawMessage `json:"tools"`
			}
			if json.Unmarshal(b, &body) != nil || len(body.Contents) != 1 || len(body.Tools) != 0 {
				return nil, fmt.Errorf("invalid tool or media request")
			}
			videos := 0
			for _, p := range body.Contents[0].Parts {
				if p.Inline.MIME != "" {
					pixels, e := base64.StdEncoding.DecodeString(p.Inline.Data)
					if e != nil || !bytes.Equal(pixels, wantBytes) || p.Inline.MIME != "video/mp4" {
						return nil, fmt.Errorf("wrong source bytes")
					}
					videos++
				}
			}
			if videos != 1 || !strings.HasSuffix(req.URL.Path, ":generateContent") {
				return nil, fmt.Errorf("missing native video")
			}
			text := "{\"prompt\":\"镜头固定，红色画面覆盖整个画幅。\"}"
			if calls.Add(1) == 2 {
				text = "{\"refusal\":\"denied\"}"
			}
			usage := map[string]int{"promptTokenCount": 10, "candidatesTokenCount": 8, "totalTokenCount": 18}
			content := map[string]any{"parts": []any{map[string]any{"text": text}}}
			candidates := []any{map[string]any{"finishReason": "STOP", "content": content}}
			result := map[string]any{"candidates": candidates, "usageMetadata": usage}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(mustJSONBytes(result))),
				Header: http.Header{"Content-Type": []string{"application/json"}}}, nil
		})}
	}
	f := newOrchestrationHTTP(t, user, id(1), provider)
	local, e := storage.NewLocal(t.TempDir())
	imageHarnessMust(t, e)
	f.service.Media.Storage = local
	path := filepath.Join(t.TempDir(), "source.mp4")
	cmd := exec.Command("ffmpeg", "-v", "error", "-f", "lavfi",
		"-i", "color=red:size=96x64:duration=1", "-c:v", "libx264", path)
	if out, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("video fixture: %v %s", e, out)
	}
	wantBytes, e = os.ReadFile(path)
	imageHarnessMust(t, e)
	team, e := (&teams.Service{DB: f.db.ORM}).Create(ctx, user, id(2), "视频反推")
	imageHarnessMust(t, e)
	asset, e := (&assets.Service{DB: f.db.ORM, Storage: local}).UploadToolVideo(
		ctx, user, team.Scope.ID, id(3), wantBytes)
	imageHarnessMust(t, e)
	enabled := true
	connection, e := f.models.SaveConnection(ctx, "", models.ConnectionInput{Name: "Native reference test",
		Provider: "openai-compatible",
		BaseURL:  "https://api.apimart.ai/v1", APIKey: "test-only", Enabled: &enabled})
	imageHarnessMust(t, e)
	upstream, window, output, maxVideos := "gemini-4-argon", 128000, 4096, 1
	model, e := f.models.SaveModel(ctx, "", models.ModelInput{Enabled: &enabled, Name: "Native video",
		ConnectionID: connection.ID,
		TemplateID:   models.ChatTemplateID, UpstreamModel: &upstream, ChatConfig: &models.ChatConfig{
			CompatibilityProfile: "gemini-native-v1", SupportsVideos: true, MaxVideos: &maxVideos,
			MaxTokensField: "max_tokens",
			ContextWindow:  &window, MaxOutputTokens: &output, CapabilitySource: "test",
			AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}})
	imageHarnessMust(t, e)
	publishScenarioModel(t, f.models, model.ID)
	const base = "/api/v1/tools/video-reverse"
	var catalog struct {
		Models    []models.ChatModel
		Available bool
	}
	imageHarnessMust(t, json.Unmarshal(f.request("GET", base+"/models", nil, 200).Body.Bytes(), &catalog))
	if !catalog.Available || len(catalog.Models) != 1 || catalog.Models[0].ID != model.ID {
		t.Fatal("wrong eligible models", catalog)
	}
	in := agent.VideoReverseInput{ScopeID: team.Scope.ID, VideoAssetID: asset.ID, RequestID: id(4),
		ModelID: model.ID, ModelRevision: "chat-v1:1"}
	bad := in
	bad.ModelID = f.modelID
	f.request("POST", base+"/tasks", bad, 400)
	bad = in
	bad.ScopeID = scope.PersonalID(user)
	f.request("POST", base+"/tasks", bad, 404)
	wait := func(reqID string) agent.VideoReverseTask {
		t.Helper()
		var task agent.VideoReverseTask
		path := base + "/requests/" + reqID + "?scopeId=" + team.Scope.ID
		end := time.Now().Add(16 * time.Second)
		for time.Now().Before(end) {
			imageHarnessMust(t, json.Unmarshal(f.request("GET", path, nil, 200).Body.Bytes(), &task))
			if task.Status != "queued" && task.Status != "running" {
				return task
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatalf("analysis timeout: %s", task.Status)
		return task
	}
	f.request("POST", base+"/tasks", in, 202)
	f.request("POST", base+"/tasks", in, 202)
	task := wait(in.RequestID)
	if task.Status != "succeeded" || task.Prompt != "镜头固定，红色画面覆盖整个画幅。" ||
		task.Source.ID != asset.ID || task.Mode != "native" {
		t.Fatalf("analysis did not produce a prompt: %+v", task)
	}
	bad = in
	bad.VideoAssetID = id(99)
	f.request("POST", base+"/tasks", bad, 409)
	f.request("GET", "/api/v1/agent/requests/"+in.RequestID, nil, 404)
	f.request("GET", base+"/requests/"+in.RequestID+"?scopeId="+scope.PersonalID(user), nil, 404)
	denied := in
	denied.RequestID = id(5)
	f.request("POST", base+"/tasks", denied, 202)
	failed := wait(denied.RequestID)
	if failed.Status != "failed" || failed.Prompt != "" || failed.ErrorCode != "video_reverse_result_invalid" ||
		calls.Load() != 2 {
		t.Fatalf("invalid output must terminate: %+v, calls %d", failed, calls.Load())
	}
	var count int64
	e = f.db.ORM.Table("credit_execution_charges").
		Where("scope_id=? AND actor_id=? AND kind='agent_model'", team.Scope.ID, user).
		Count(&count).Error
	imageHarnessMust(t, e)
	if count != 2 {
		t.Fatal("charges must use source scope", count)
	}
	imageHarnessMust(t, f.db.ORM.Model(&scope.Member{}).
		Where("user_id=? AND team_id=?", user, team.Team.ID).Update("active", false).Error)
	f.request("GET", base+"/requests/"+in.RequestID+"?scopeId="+team.Scope.ID, nil, 404)
}
