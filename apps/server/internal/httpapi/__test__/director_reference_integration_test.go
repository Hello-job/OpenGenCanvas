package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func testDirectorReferences(t *testing.T, ctx context.Context, db *database.DB, service *agent.Service,
	ms *storefront.Service, canvases *canvas.Service, model models.Published, config models.ChatConfig,
	request func(string, string, any, string, int) []byte, token string) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	id := func(n int) string { return fmt.Sprintf("df000000-0000-4000-8000-%012d", n) }
	local, err := storage.NewLocal(t.TempDir())
	must(err)
	media := generation.New(db, ms, nil, local)
	media.Canvases = canvases
	service.Media = media
	var imageBytes bytes.Buffer
	must(png.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 80, 60))))
	info, err := local.Put(id(1), imageBytes.Bytes())
	must(err)
	asset := assets.Asset{ID: id(1), UserID: "director-task-user", StorageBackend: "local", StorageKey: id(1), ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
	must(db.ORM.Create(&asset).Error)
	cid, nid, page := id(2), id(3), id(4)
	_, err = canvases.Create(ctx, asset.UserID, cid, "参考图布景")
	must(err)
	lease, err := canvases.Claim(ctx, asset.UserID, cid, canvas.LeaseInput{SessionID: page})
	must(err)
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	encoded, err := os.ReadFile("../../../../web/tests/fixtures/director.json")
	must(err)
	var doc canvas.DirectorDeskNodeDocument
	must(json.Unmarshal(encoded, &doc))
	doc.Project.Scene.PanoramaAssetID = asset.ID
	doc.Generation = &canvas.DirectorGeneration{RequestID: id(5), ModelID: model.ID, ModelRevision: "chat-v1:1", DocumentUpdatedAt: doc.UpdatedAt, Prompt: "按参考图布置人物和机位", Status: "pending"}
	node := canvas.Node{ID: nid, Type: "director", Name: "导演台", SchemaVersion: 1, Size: canvas.Size{Width: 420, Height: 236}, Data: canvas.Data{Prompt: doc.Generation.Prompt, Director: &doc}}
	imageNode := canvas.Node{ID: id(6), Type: "image", Name: "参考图", SchemaVersion: 1, Size: canvas.Size{Width: 350, Height: 220}, Data: canvas.Data{AssetID: asset.ID}}
	edge := canvas.Edge{ID: id(7), Source: imageNode.ID, Target: nid, SourcePort: "image", TargetPort: "panorama"}
	_, err = canvases.Save(ctx, asset.UserID, cid, canvas.Batch{Access: access, RequestID: id(8), Nodes: canvas.NodeBatch{Create: []canvas.Node{node, imageNode}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{edge}}})
	must(err)
	input := agent.Input{RequestID: doc.Generation.RequestID, ModelID: model.ID, ModelRevision: doc.Generation.ModelRevision, Director: &agent.DirectorInput{CanvasID: cid, NodeID: nid, CanvasRevision: 1, SessionID: page, LeaseGeneration: lease.Generation, DocumentUpdatedAt: doc.UpdatedAt}}
	must(db.ORM.Model(&models.Published{}).Where("id=?", model.ID).Update("enabled", true).Error)
	request("POST", "/api/v1/agent/runs", input, token, 400) // No image capability yet.
	maxImages := 1
	config.CompatibilityProfile = "openai-chat-v1"
	config.SupportsImages = true
	config.MaxImages = &maxImages
	must(db.ORM.Model(&models.Published{}).Where("id=?", model.ID).Update("chat_config", mustJSON(config)).Error)
	// Ownership is checked at admission, even if a previously saved binding was valid.
	must(db.ORM.Model(&assets.Asset{}).Where("id=?", asset.ID).Update("user_id", "director-task-other").Error)
	request("POST", "/api/v1/agent/runs", input, token, 404)
	must(db.ORM.Model(&assets.Asset{}).Where("id=?", asset.ID).Update("user_id", asset.UserID).Error)
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &run))
	oldClient := service.Client
	defer func() { service.Client = oldClient }()
	project := doc.Project
	project.Scene.PanoramaAssetID = ""
	project.CameraShots = nil
	resultJSON := string(mustJSON(project))
	posts := 0
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts++
		raw, err := io.ReadAll(req.Body)
		must(err)
		var body struct {
			Tools    json.RawMessage `json:"tools"`
			Messages []struct {
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
		}
		must(json.Unmarshal(raw, &body))
		if len(body.Tools) > 0 {
			t.Fatal("visual director inherited tools")
		}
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
					t.Fatal("pixel missing")
				}
				decoded, e := base64.StdEncoding.DecodeString(payload)
				must(e)
				_, e = storage.Inspect(decoded)
				must(e)
			}
		}
		if pixels != 1 {
			t.Fatal("reference not resolved into actual pixels", pixels)
		}
		stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{"content": resultJSON}, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "stop"}}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
	})}
	must(service.Execute(ctx, run.ID))
	if posts != 1 {
		t.Fatal("visual execution not singular")
	}
	previewPath := "/api/v1/agent/requests/" + input.RequestID + "/director-preview"
	var preview agent.DirectorPreview
	must(json.Unmarshal(request("GET", previewPath, nil, token, 200), &preview))
	if preview.Director.Project.Scene.PanoramaAssetID != asset.ID {
		t.Fatal("background asset not preserved")
	}
	// A removed reference invalidates preview without touching the director doc.
	_, err = canvases.Save(ctx, asset.UserID, cid, canvas.Batch{Access: access, RequestID: id(9), BaseRevision: 1, Edges: canvas.EdgeBatch{Delete: []string{edge.ID}}})
	must(err)
	request("GET", previewPath, nil, token, 409)
	// A queued task cannot invoke provider tools or media even when output asks it.
	var count int64
	must(db.ORM.Table("image_tasks").Count(&count).Error)
	if count != 0 {
		t.Fatal("director generated images")
	}
}
