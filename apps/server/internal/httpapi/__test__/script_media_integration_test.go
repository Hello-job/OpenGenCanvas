package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func testScriptReferenceMedia(t *testing.T, ctx context.Context, db *database.DB, service *agent.Service,
	ms *storefront.Service, canvases *canvas.Service, model models.Published, config models.ChatConfig,
	request func(string, string, any, string, int) []byte, token string, native bool, large bool) {
	if !storage.VideoSamplingAvailable() {
		t.Fatal("FFmpeg and ffprobe required for script media integration")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	prefix := "cf"
	if native {
		prefix = "df"
	}
	if large {
		prefix = "ef"
	}
	id := func(n int) string { return fmt.Sprintf(prefix+"000000-0000-4000-8000-%012d", n) }
	if native {
		config.CompatibilityProfile = "gemini-native-v1"
		enabled, upstream := true, "gemini-4-argon"
		connection, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Native Gemini " + prefix, Provider: "openai-compatible", BaseURL: "https://api.apimart.ai/v1", APIKey: "script-backend-fixture-secret", Enabled: &enabled})
		must(e)
		model.ConnectionID = connection.ID
		var err error
		model, err = ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: model.ConnectionID, TemplateID: models.ChatTemplateID, Name: upstream, Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
		must(err)
		publishScenarioModel(t, ms, model.ID)
	}
	local, err := storage.NewLocal(t.TempDir())
	must(err)
	media := generation.New(db, ms, nil, local)
	media.Canvases = canvases
	service.Media = media
	media.InputBaseURL = "https://native-media.example.test"
	var imageBytes bytes.Buffer
	must(png.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 80, 60))))
	info, err := local.Put(id(1), imageBytes.Bytes())
	must(err)
	imageAsset := assets.Asset{ID: id(1), UserID: "script-backend-user", StorageBackend: "local", StorageKey: id(1), ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
	must(db.ORM.Create(&imageAsset).Error)
	videoPath := filepath.Join(t.TempDir(), "video.mp4")
	if out, err := exec.Command("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=8:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", videoPath).CombinedOutput(); err != nil {
		t.Fatalf("video fixture: %v %s", err, out)
	}
	videoBytes, err := os.ReadFile(videoPath)
	must(err)
	if large {
		padding := make([]byte, 17*1024*1024)
		binary.BigEndian.PutUint32(padding[:4], uint32(len(padding)))
		copy(padding[4:8], "free")
		videoBytes = append(videoBytes, padding...)
	}
	info, err = local.PutVideo(id(2), videoBytes)
	must(err)
	videoAsset := assets.Asset{ID: id(2), UserID: imageAsset.UserID, StorageBackend: "local", StorageKey: id(2), ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
	must(db.ORM.Table("video_assets").Create(&videoAsset).Error)
	cid, nid := id(3), id(4)
	_, err = canvases.Create(ctx, imageAsset.UserID, cid, "视觉脚本")
	must(err)
	lease, err := canvases.Claim(ctx, imageAsset.UserID, cid, canvas.LeaseInput{SessionID: id(5)})
	must(err)
	access := canvas.Access{SessionID: id(5), Generation: lease.Generation}
	mode := "full"
	understanding := "frames"
	if native {
		understanding = "native"
	}
	doc := &canvas.ScriptDocument{SchemaVersion: 1, Revision: 1, Assets: []canvas.ScriptAsset{}, Shots: []canvas.ScriptShot{{ID: id(6), Duration: 5, AssetIDs: []string{}}}, Draft: &canvas.ScriptDraftRequest{VideoUnderstanding: understanding, ProtocolVersion: 2, RequestID: id(7), ModelID: model.ID, ModelRevision: "chat-v1:1", Mode: &mode, Text: "server task", BaseRevision: 1}}
	node := canvas.Node{ID: nid, Type: "script", SchemaVersion: 1, Name: "视觉脚本", Size: canvas.Size{Width: 860, Height: 420}, Data: canvas.Data{Script: doc}}
	img := canvas.Node{ID: id(8), Type: "image", SchemaVersion: 1, Name: "角色参考", Size: canvas.Size{Width: 360, Height: 280}, Data: canvas.Data{AssetID: imageAsset.ID}}
	video := canvas.Node{ID: id(9), Type: "video", SchemaVersion: 1, Name: "动作参考", Size: img.Size, Data: canvas.Data{AssetID: videoAsset.ID}}
	_, err = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(10), Nodes: canvas.NodeBatch{Create: []canvas.Node{node, img, video}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: id(11), Source: img.ID, Target: nid, SourcePort: "image", TargetPort: "reference-image"}, {ID: id(12), Source: video.ID, Target: nid, SourcePort: "video", TargetPort: "reference-video", Order: 1}}}})
	must(err)
	input := agent.Input{RequestID: id(7), ModelID: model.ID, ModelRevision: "chat-v1:1", Script: &agent.ScriptInput{VideoUnderstanding: understanding, CanvasID: cid, NodeID: nid, ScriptRevision: 1, Mode: "full", CanvasRevision: 1, SessionID: access.SessionID, LeaseGeneration: access.Generation}}
	request("POST", "/api/v1/agent/runs", input, token, 400) // Text-only configuration cannot silently discard pixels.
	limit := 16
	config.SupportsImages = true
	config.MaxImages = &limit
	config.CompatibilityProfile = "openai-chat-v1"
	if native {
		limit := 2
		config.CompatibilityProfile = "gemini-native-v1"
		config.SupportsVideos = true
		config.MaxVideos = &limit
	}
	model, err = ms.SaveModel(ctx, model.ID, models.ModelInput{Enabled: &model.Enabled, Version: model.Version, ConnectionID: model.ConnectionID, TemplateID: models.ChatTemplateID, Name: model.Name, ChatConfig: &config})
	must(err)
	publishScenarioModel(t, ms, model.ID)
	revision := fmt.Sprintf("chat-v1:%d", model.Version)
	doc.Revision++
	doc.Draft.ModelRevision = revision
	doc.Draft.BaseRevision = doc.Revision
	_, err = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(13), BaseRevision: 1, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: doc}}}}}})
	must(err)
	input.ModelRevision = revision
	input.Script.CanvasRevision = 2
	input.Script.ScriptRevision = doc.Revision
	// Defense against a forged/stale asset binding at the authority boundary.
	must(db.ORM.Table("video_assets").Where("id=?", videoAsset.ID).Update("user_id", "script-backend-other").Error)
	request("POST", "/api/v1/agent/runs", input, token, 404)
	must(db.ORM.Table("video_assets").Where("id=?", videoAsset.ID).Update("user_id", imageAsset.UserID).Error)
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &run))
	var same agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &same))
	if same.ID != run.ID {
		t.Fatal("media admission not idempotent")
	}
	posts := 0
	resultJSON := `{"style":"写实","assets":[],"shots":[{"duration":5,"description":"根据参考画面走入车站","shotSize":"全景","lighting":"晨光","dialogue":"","sound":"","camera":"推进","assetKeys":[]}]}`
	if native {
		resultJSON = `{"style":"写实","assets":[],"shots":[{"duration":5,"description":"根据参考画面走入车站","shotSize":"全景","lighting":"晨光","dialogue":"音轨测试对白","sound":"测试音轨","bgm":"","sfx":"","camera":"推进","sourceVideoIndex":1,"sourceStart":0,"sourceEnd":2,"assetKeys":[]}]}`
	}
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts++
		if req.GetBody != nil {
			t.Fatal("billable request replay enabled")
		}
		if native {
			if req.URL.Path != "/v1beta/models/gemini-4-argon:generateContent" || req.Header.Get("Authorization") != "Bearer script-backend-fixture-secret" || req.Header.Get("Accept") != "application/json" {
				t.Fatal("native endpoint or headers missing", req.URL.Path)
			}
			var body struct {
				Contents []struct {
					Parts []struct {
						Inline *struct {
							MIME string `json:"mimeType"`
							Data string `json:"data"`
						} `json:"inlineData"`
						File *struct {
							URI  string `json:"fileUri"`
							MIME string `json:"mimeType"`
						} `json:"fileData"`
					} `json:"parts"`
				} `json:"contents"`
			}
			rawBody, _ := io.ReadAll(req.Body)
			must(json.Unmarshal(rawBody, &body))
			videos, images := 0, 0
			for _, content := range body.Contents {
				for _, part := range content.Parts {
					if part.Inline != nil {
						data, e := base64.StdEncoding.DecodeString(part.Inline.Data)
						must(e)
						if part.Inline.MIME == "video/mp4" {
							videos++
							if !bytes.Equal(data, videoBytes) {
								t.Fatal("original audio/video bytes changed")
							}
						} else if part.Inline.MIME == "image/jpeg" {
							images++
						}
					}
					if part.File != nil {
						videos++
						u, e := url.Parse(part.File.URI)
						must(e)
						delivered := request("GET", u.RequestURI(), nil, "", 200)
						if !bytes.Equal(delivered, videoBytes) {
							t.Fatal("signed delivery changed container")
						}
						bad := strings.Replace(u.RequestURI(), videoAsset.ID, imageAsset.ID, 1)
						request("GET", bad, nil, "", 404)
						sealed, e := ms.SealExecution("script-video:"+run.ID+":"+videoAsset.ID, time.Now().Add(-time.Minute).Unix())
						must(e)
						q := u.Query()
						q.Set("token", base64.RawURLEncoding.EncodeToString(sealed))
						u.RawQuery = q.Encode()
						request("GET", u.RequestURI(), nil, "", 404)
					}
				}
			}
			if videos != 1 || images != 1 {
				t.Fatal("native mixed media missing", videos, images)
			}
			response := map[string]any{"candidates": []any{map[string]any{"finishReason": "STOP", "content": map[string]any{"parts": []any{map[string]any{"text": resultJSON}}}}}, "usageMetadata": map[string]int{"promptTokenCount": 300, "candidatesTokenCount": 100, "totalTokenCount": 400}}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(mustJSONBytes(response))), Header: http.Header{"Content-Type": []string{"application/json"}}}, nil
		}
		var body struct {
			Messages []struct {
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
		}
		raw, _ := io.ReadAll(req.Body)
		must(json.Unmarshal(raw, &body))
		pixels := 0
		for _, msg := range body.Messages {
			var blocks []struct {
				Type     string `json:"type"`
				ImageURL struct {
					URL string `json:"url"`
				} `json:"image_url"`
			}
			if json.Unmarshal(msg.Content, &blocks) != nil {
				continue
			}
			for _, block := range blocks {
				if block.Type != "image_url" {
					continue
				}
				pixels++
				_, payload, ok := strings.Cut(block.ImageURL.URL, ";base64,")
				if !ok {
					t.Fatal("pixels missing")
				}
				dataBytes, e := base64.StdEncoding.DecodeString(payload)
				must(e)
				if _, e = storage.Inspect(dataBytes); e != nil {
					t.Fatal("marker sent instead of decoded pixels", e)
				}
			}
		}
		if pixels != 9 || !bytes.Contains(raw, []byte("1.750")) {
			t.Fatal("image/video pixels or timestamps missing", pixels)
		}
		delta := map[string]any{"content": resultJSON}
		stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "stop"}}, "usage": map[string]int{"prompt_tokens": 23, "completion_tokens": 12, "total_tokens": 35}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
	})}
	must(service.Execute(ctx, run.ID))
	detail, err := service.Run(ctx, imageAsset.UserID, run.ID, false)
	must(err)
	if detail.Run.Status != "succeeded" || posts != 1 {
		t.Fatal("visual script execution failed", detail.Run.Status, detail.Run.ErrorCode, posts)
	}
	var preview agent.ScriptPreview
	must(json.Unmarshal(request("GET", "/api/v1/agent/requests/"+input.RequestID+"/script-preview", nil, token, 200), &preview))
	if preview.Script.Shots[0].Description != "根据参考画面走入车站" {
		t.Fatal("visual script result missing")
	}
	// Changing/removing a media reference blocks stale result application.
	_, err = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(14), BaseRevision: 2, Edges: canvas.EdgeBatch{Delete: []string{id(12)}}})
	must(err)
	request("GET", "/api/v1/agent/requests/"+input.RequestID+"/script-preview", nil, token, 409)
	_, err = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(15), BaseRevision: 3, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: id(12), Source: video.ID, Target: nid, SourcePort: "video", TargetPort: "reference-video", Order: 1}}}})
	must(err)
	request("POST", "/api/v1/canvases/"+cid+"/batch", canvas.Batch{Access: access, RequestID: id(16), BaseRevision: 4, ScriptApply: &canvas.ScriptApply{NodeID: nid, RequestID: input.RequestID}, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: preview.Script}}}}}}, token, 200)
	if posts != 1 {
		t.Fatal("saving generated again")
	}
	if native {
		if preview.Script.Shots[0].SourceStart == nil || *preview.Script.Shots[0].SourceStart != 0 || preview.Script.Shots[0].SourceEnd == nil || *preview.Script.Shots[0].SourceEnd != 2 || preview.Script.Shots[0].SourceVideoNodeID != video.ID || preview.Script.Shots[0].Dialogue != "音轨测试对白" {
			t.Fatal("audio/timestamps lost")
		}
		current, e := canvases.Get(ctx, imageAsset.UserID, cid)
		must(e)
		next := preview.Script
		next.Revision++
		next.Draft = &canvas.ScriptDraftRequest{ProtocolVersion: 2, RequestID: id(18), ModelID: model.ID, ModelRevision: revision, Mode: &mode, VideoUnderstanding: "native", Text: "server task", BaseRevision: next.Revision}
		_, e = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(19), BaseRevision: current.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: next}}}}}})
		must(e)
		input.RequestID = id(18)
		input.Script.ScriptRevision = next.Revision
		input.Script.CanvasRevision = current.Canvas.Revision + 1
		var uncertain agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &uncertain))
		before := posts
		service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) { posts++; return nil, io.ErrUnexpectedEOF })}
		must(service.Execute(ctx, uncertain.ID))
		must(service.Execute(ctx, uncertain.ID))
		detail, e = service.Run(ctx, imageAsset.UserID, uncertain.ID, false)
		must(e)
		if detail.Run.Status != "uncertain" || posts != before+1 {
			t.Fatal("unknown native outcome retried/fell back", detail.Run.Status, posts)
		}
		// MAX_TOKENS is an executed request even though its truncated scene
		// cannot be applied. Do not refund it as an upstream rejection.
		current, e = canvases.Get(ctx, imageAsset.UserID, cid)
		must(e)
		next.Revision++
		next.Draft.RequestID, next.Draft.BaseRevision = id(20), next.Revision
		_, e = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(21), BaseRevision: current.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: next}}}}}})
		must(e)
		input.RequestID = id(20)
		input.Script.ScriptRevision, input.Script.CanvasRevision = next.Revision, current.Canvas.Revision+1
		var truncated agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &truncated))
		service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
			posts++
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"candidates":[{"finishReason":"MAX_TOKENS"}]}`)), Header: http.Header{"Content-Type": []string{"application/json"}}}, nil
		})}
		before = posts
		must(service.Execute(ctx, truncated.ID))
		must(service.Execute(ctx, truncated.ID))
		detail, e = service.Run(ctx, imageAsset.UserID, truncated.ID, false)
		must(e)
		if detail.Run.Status != "failed" || detail.Run.ErrorCode != "agent_output_limit" || posts != before+1 || detail.Run.Billing == nil || detail.Run.Billing.State != "settled" {
			t.Fatal("native truncation billing disposition", detail.Run.Status, detail.Run.ErrorCode, detail.Run.Billing)
		}
		for _, step := range detail.Steps {
			if step.Kind == "model" && (step.Billing == nil || step.Billing.State != "settled") {
				t.Fatal("executed native request was refunded", step.Billing)
			}
		}
		return
	}
	// Decoder failures happen before any billable POST, and executing the failed
	// task again must not restart it or invoke the model.
	broken := videoAsset
	broken.ID, broken.StorageKey = id(17), imageAsset.StorageKey
	must(db.ORM.Table("video_assets").Create(&broken).Error)
	current, err := canvases.Get(ctx, imageAsset.UserID, cid)
	must(err)
	next := preview.Script
	next.Revision++
	next.Draft = &canvas.ScriptDraftRequest{VideoUnderstanding: understanding, ProtocolVersion: 2, RequestID: id(18), ModelID: model.ID, ModelRevision: revision, Mode: &mode, Text: "server task", BaseRevision: next.Revision}
	_, err = canvases.Save(ctx, imageAsset.UserID, cid, canvas.Batch{Access: access, RequestID: id(19), BaseRevision: current.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: next}}}, {ID: video.ID, Changes: canvas.NodeChanges{Data: &canvas.Data{AssetID: broken.ID}}}}}})
	must(err)
	input.RequestID = id(18)
	input.Script.ScriptRevision = next.Revision
	input.Script.CanvasRevision = current.Canvas.Revision + 1
	var failed agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &failed))
	must(service.Execute(ctx, failed.ID))
	detail, err = service.Run(ctx, imageAsset.UserID, failed.ID, false)
	must(err)
	if detail.Run.Status != "failed" || detail.Run.ErrorCode != "script_video_decode_failed" || posts != 1 {
		t.Fatal("decoder failure billed or not surfaced", detail.Run.Status, detail.Run.ErrorCode, posts)
	}
	must(service.Execute(ctx, failed.ID))
	if posts != 1 {
		t.Fatal("failed task automatically regenerated")
	}
}
