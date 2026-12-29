package httpapitest

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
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
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestAgentComposerIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	// This fixture owns a disposable database. Immutable price and ledger rows
	// keep their actor and model references until the runner removes that database.
	password := "Composer fixture password 123!"
	hash, _ := auth.HashPassword(password)
	for _, role := range []string{"user", "other"} {
		if err := db.ORM.Create(&auth.User{ID: "composer-" + role, Email: "composer-" + role + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	publicURL := "http://127.0.0.1:3134"
	accounts := auth.New(db.ORM, publicURL, nil)
	_, token, _ := accounts.Login(ctx, "composer-user@example.test", password)
	_, other, _ := accounts.Login(ctx, "composer-other@example.test", password)
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{13}, 32)))
	enabled := true
	connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Composer fixture", Provider: "openai-compatible", BaseURL: "https://composer.example.com/v1", APIKey: "composer-fixture-secret", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	upstream, window, output := "composer-vision", 128000, 8192
	config := models.ChatConfig{CompatibilityProfile: "openai-chat-v1", SupportsImages: true, MaxImages: imagePtr(2), MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "Fixture verified vision", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "视觉测试模型", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	if err != nil {
		t.Fatal(err)
	}
	textUpstream := "composer-text"
	textModel, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "文本测试模型", Enabled: &enabled, UpstreamModel: &textUpstream, ChatConfig: imagePtr(func() models.ChatConfig { c := config; c.SupportsImages = false; c.MaxImages = nil; return c }())})
	if err != nil {
		t.Fatal(err)
	}
	provider, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Composer images", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "composer-media-fixture", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	imageModel, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: provider.ID, TemplateID: "apimart:seedream-4.5", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Create(&auth.User{
		ID: "composer-admin", Email: "composer-admin@example.test",
		PasswordHash: hash, Role: "admin"}).Error; err != nil {
		t.Fatal(err)
	}
	pricing := &credits.Service{DB: db.ORM, Models: modelService}
	for _, id := range []string{model.ID, textModel.ID, imageModel.ID} {
		listFixture(t, pricing, "composer-admin", id, 0)
	}
	catalog, err := modelService.Public(ctx)
	if err != nil {
		t.Fatal(err)
	}
	revision := ""
	for _, candidate := range catalog {
		if candidate.ID == imageModel.ID {
			revision = candidate.Revision
		}
	}
	// Each capability change invalidates the previous retail revision.
	reprice := func(id string) {
		t.Helper()
		d, e := modelService.ChannelDefinition(ctx, id)
		mustProvider(t, e)
		var version int64
		mustProvider(t, db.ORM.Table("model_price_books").Select("version").
			Where("model_id=?", id).Scan(&version).Error)
		_, e = pricing.Publish(ctx, "composer-admin", id, credits.PriceInput{
			Version: version, TemplateRevision: d.Revision,
			Rules: []credits.Rule{{Action: "inference", When: map[string]any{}, Unit: "request", Rate: "2000"}}})
		mustProvider(t, e)
	}
	// Recreate a pre-limit catalogue and execute the actual upgrade SQL without
	// deleting Goose history: newer migrations may already follow version 23.
	beforeVersion := model.Version
	if err := db.ORM.Exec("UPDATE published_models SET chat_config = chat_config - 'maxImages' WHERE id IN (?, ?)", model.ID, textModel.ID).Error; err != nil {
		t.Fatal(err)
	}
	upgrade, err := os.ReadFile("../../database/migrations/00023_agent_image_limits.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.ORM.Exec(strings.TrimPrefix(strings.Split(string(upgrade), "-- +goose Down")[0], "-- +goose Up")).Error; err != nil {
		t.Fatal(err)
	}
	reprice(model.ID)
	reprice(textModel.ID)
	migrated, err := modelService.PublicChat(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, candidate := range migrated {
		if candidate.ID == model.ID && (candidate.MaxImages != 4 || candidate.Revision != fmt.Sprintf("chat-v1:%d", beforeVersion+1)) {
			t.Fatal("legacy vision migration failed", candidate)
		}
		if candidate.ID == textModel.ID && candidate.MaxImages != 0 {
			t.Fatal("legacy text migration failed")
		}
	}
	model, err = modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: beforeVersion + 1, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &config})
	if err != nil {
		t.Fatal(err)
	}
	reprice(model.ID)
	textModel.Version++
	for _, limit := range []int{0, 33} {
		invalid := config
		invalid.MaxImages = imagePtr(limit)
		if _, err := modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: model.Version, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &invalid}); err == nil {
			t.Fatal("invalid persisted limit accepted", limit)
		}
	}
	store, err := storage.New(db.ORM, modelService, t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	media := generation.New(db, modelService, &apimartComposerClient, store)
	media.Canvases = canvas.New(db.ORM)
	runtime, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, err := agent.New(db, modelService, "node", runtime, "")
	if err != nil {
		t.Fatal(err)
	}
	service.Media = media
	var calls, vision, documents atomic.Int32
	var privateReverse atomic.Bool
	var proposeMedia atomic.Bool
	var pixelOrder atomic.Value
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		calls.Add(1)
		raw, _ := io.ReadAll(req.Body)
		if strings.Contains(string(raw), "opengencanvas-image:") ||
			strings.Contains(string(raw), "composer-fixture-secret") {
			t.Error("private marker leaked")
		}
		var body struct {
			Messages []struct {
				Role    string          `json:"role"`
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			return nil, err
		}
		if strings.Contains(string(raw), "canvas-text-fixture") &&
			(bytes.Contains(raw, []byte(`"tools":`)) || bytes.Contains(raw, []byte(`"tool_choice":`))) {
			t.Error("canvas text exposed tools")
		}
		if strings.Contains(string(raw), "请根据提供的参考图片反推") {
			var wire struct {
				Tools []json.RawMessage `json:"tools"`
			}
			if err := json.Unmarshal(raw, &wire); err != nil || len(wire.Tools) != 0 {
				t.Error("reverse prompt exposed executable tools", err)
			}
			privateReverse.Store(true)
		}
		hasTool := false
		colors := []string{}
		for _, message := range body.Messages {
			if message.Role == "tool" {
				hasTool = true
			}
			if strings.Contains(string(message.Content), "shipment") {
				documents.Add(1)
			}
			var blocks []struct {
				Type     string `json:"type"`
				ImageURL struct {
					URL string `json:"url"`
				} `json:"image_url"`
			}
			if json.Unmarshal(message.Content, &blocks) != nil {
				continue
			}
			for _, block := range blocks {
				if block.Type == "image_url" {
					data, e := base64.StdEncoding.DecodeString(strings.TrimPrefix(block.ImageURL.URL, "data:image/jpeg;base64,"))
					if e != nil {
						t.Error(e)
					}
					pic, _, e := image.Decode(bytes.NewReader(data))
					if e != nil || pic.Bounds().Dx() > 1024 {
						t.Error("invalid vision pixels", e)
					}
					if e == nil {
						r, _, b, _ := pic.At(0, 0).RGBA()
						if b > r {
							colors = append(colors, "blue")
						} else {
							colors = append(colors, "orange")
						}
					}
					vision.Add(1)
				}
			}
		}
		pixelOrder.Store(colors)
		bodyText := "data: " + string(mustComposerJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]string{"content": "已读取附件并收到图片。"}, "finish_reason": nil}}})) + "\n\ndata: " + string(mustComposerJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "stop"}}})) + "\n\ndata: [DONE]\n\n"
		if proposeMedia.Load() && !hasTool {
			delta := map[string]any{"tool_calls": []any{map[string]any{
				"index": 0, "id": "composer_generate", "type": "function",
				"function": map[string]any{
					"name":      "ogc_create_media",
					"arguments": `{"kind":"image","prompt":"Two reference composition"}`,
				},
			}}}
			bodyText = "data: " + string(mustComposerJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}})) + "\n\ndata: " + string(mustComposerJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "tool_calls"}}})) + "\n\ndata: [DONE]\n\n"
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(bodyText))}, nil
	})}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register}, jobs.Registration{Queue: "images", Register: media.Register})
	if err != nil {
		t.Fatal(err)
	}
	service.Queue, media.Queue = queue, queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, store)
	registerModelRoutes(router, accounts, modelService)
	canvasapi.Register(router, accounts, media.Canvases)
	mediaapi.Register(router, accounts, media)
	agentapi.Register(router, accounts, service)
	creditsapi.Register(router, accounts, modelService, &apimartComposerClient, store)
	request := func(method, path, cookie string, input any, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewReader(mustComposerJSON(input)))
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		req.Header.Set("Origin", publicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	upload := func(path, cookie, requestID, name string, data []byte, want int) []byte {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		_ = form.WriteField("input", string(mustComposerJSON(map[string]string{"requestId": requestID})))
		part, _ := form.CreateFormFile("file", name)
		_, _ = part.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", path, &body)
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		req.Header.Set("Origin", publicURL)
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("upload %s: %d want %d %s", name, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	uid := func(n int) string { return fmt.Sprintf("fefefefe-0000-4000-8000-%012d", n) }
	var pngData bytes.Buffer
	pic := image.NewRGBA(image.Rect(0, 0, 1500, 100))
	for x := 0; x < 1500; x++ {
		for y := 0; y < 100; y++ {
			pic.Set(x, y, color.RGBA{R: 230, G: 100, B: 60, A: 255})
		}
	}
	_ = png.Encode(&pngData, pic)
	upload("/api/v1/agent/images/upload", "", uid(1), "photo.png", pngData.Bytes(), 401)
	var asset assets.Asset
	json.Unmarshal(upload("/api/v1/agent/images/upload", token, uid(1), "photo.png", pngData.Bytes(), 201), &asset)
	var replay assets.Asset
	json.Unmarshal(upload("/api/v1/agent/images/upload", token, uid(1), "photo.png", pngData.Bytes(), 201), &replay)
	if replay.ID != asset.ID {
		t.Fatal("image replay changed asset")
	}
	var file assets.AgentFile
	json.Unmarshal(upload("/api/v1/agent/files/upload", token, uid(2), "brief.txt", []byte("shipment: next week; keep product orange"), 201), &file)
	upload("/api/v1/agent/files/upload", token, uid(2), "brief.txt", []byte("changed"), 409)
	upload("/api/v1/agent/files/upload", token, uid(3), "invalid.pdf", []byte("%PDF-broken"), 400)
	request("GET", "/api/v1/agent/files/"+file.ID+"/metadata", other, nil, 404)
	request("GET", "/api/v1/agent/files/"+file.ID, other, nil, 404)
	if body := request("GET", "/api/v1/agent/files/"+file.ID, token, nil, 200); !strings.Contains(string(body), "shipment") {
		t.Fatal("file bytes changed")
	}
	var docx bytes.Buffer
	zipWriter := zip.NewWriter(&docx)
	part, _ := zipWriter.Create("word/document.xml")
	_, _ = part.Write([]byte(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>shipment DOCX</w:t></w:r></w:p></w:body></w:document>`))
	_ = zipWriter.Close()
	upload("/api/v1/agent/files/upload", token, uid(4), "brief.docx", docx.Bytes(), 201)
	input := agent.Input{RequestID: uid(5), ModelID: model.ID, ModelRevision: fmt.Sprintf("chat-v1:%d", model.Version), Text: "看[image 1]，读取[file 1]", Parts: []agent.PromptPart{{Type: "text", Text: "看"}, {Type: "image", AssetID: asset.ID}, {Type: "text", Text: "，读取"}, {Type: "file", FileID: file.ID}}}
	forged := input
	forged.RequestID = uid(6)
	request("POST", "/api/v1/agent/runs", other, forged, 400)
	var run agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", token, input, 202), &run)
	request("POST", "/api/v1/agent/runs", token, input, 202)
	badConfig := config
	badConfig.CompatibilityProfile = "deepseek-chat-v1"
	if _, err := modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: model.Version, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &badConfig}); err == nil {
		t.Fatal("unsupported vision profile accepted")
	}
	changed := config
	changed.SupportsImages = false
	changed.MaxImages = nil
	model, err = modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: model.Version, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &changed})
	if err != nil || calls.Load() != 0 {
		t.Fatal("capability save called provider or failed", err)
	}
	var jobs int64
	db.ORM.Table("river_job").Where("args->>'runId' = ?", run.ID).Count(&jobs)
	if jobs != 1 {
		t.Fatal("run/queue idempotency", jobs)
	}
	if err := service.Execute(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	var detail agent.Detail
	json.Unmarshal(request("GET", "/api/v1/agent/runs/"+run.ID, token, nil, 200), &detail)
	if detail.Run.Status != "succeeded" || vision.Load() != 1 || documents.Load() == 0 {
		t.Fatal("vision/file consumption failed", detail.Run.Status, detail.Run.ErrorCode, vision.Load(), documents.Load())
	}
	if strings.Contains(string(mustComposerJSON(detail)), "data:image/") || strings.Contains(string(mustComposerJSON(detail)), "composer-fixture-secret") {
		t.Fatal("private pixels or credentials returned")
	}
	model, err = modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: model.Version, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &config})
	if err != nil {
		t.Fatal(err)
	}
	reprice(model.ID)
	input.ModelRevision = fmt.Sprintf("chat-v1:%d", model.Version)
	textInput := input
	textInput.RequestID = uid(7)
	textInput.ModelID, textInput.ModelRevision = textModel.ID, fmt.Sprintf("chat-v1:%d", textModel.Version)
	request("POST", "/api/v1/agent/runs", token, textInput, 400)
	textInput.MediaOptions = &agent.MediaOptions{PermissionMode: "manual", Image: &agent.MediaSelection{ID: imageModel.ID, Revision: revision}}
	json.Unmarshal(request("POST", "/api/v1/agent/runs", token, textInput, 202), &run)
	if err := service.Execute(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if vision.Load() != 1 {
		t.Fatal("text model was sent pixels")
	}
	if calls.Load() != 2 {
		t.Fatal("upload or replay created an extra provider request", calls.Load())
	}
	// A failed queue write must not leave an accepted run or message behind.
	if err := db.ORM.Exec(`CREATE FUNCTION reject_composer_job()
 RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.kind='opengencanvas.agent.v1' THEN RAISE EXCEPTION 'fixture queue rejected'; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER reject_composer_job BEFORE INSERT ON river_job
 FOR EACH ROW EXECUTE FUNCTION reject_composer_job()`).Error; err != nil {
		t.Fatal(err)
	}
	failed := input
	failed.RequestID = uid(20)
	request("POST", "/api/v1/agent/runs", token, failed, 500)
	if err := db.ORM.Exec("DROP TRIGGER reject_composer_job ON river_job; DROP FUNCTION reject_composer_job()").Error; err != nil {
		t.Fatal(err)
	}
	var count int64
	db.ORM.Table("agent_runs").Where("request_id = ?", failed.RequestID).Count(&count)
	if count != 0 {
		t.Fatal("failed queue write left a run")
	}
	// Explicit node references freeze only the matching asset on the owned canvas.
	canvasService := media.Canvases
	if _, err := canvasService.Create(ctx, "composer-user", uid(21), "Agent reference"); err != nil {
		t.Fatal(err)
	}
	lease, err := canvasService.Claim(ctx, "composer-user", uid(21), canvas.LeaseInput{SessionID: uid(22)})
	if err != nil {
		t.Fatal(err)
	}
	source := canvas.Node{ID: uid(23), Type: "image", SchemaVersion: 1, Name: "Owned image", Size: canvas.Size{Width: 480, Height: 270}, Data: canvas.Data{AssetID: asset.ID}}
	if _, err := canvasService.Save(ctx, "composer-user", uid(21), canvas.Batch{Access: canvas.Access{SessionID: uid(22), Generation: lease.Generation}, RequestID: uid(24), Nodes: canvas.NodeBatch{Create: []canvas.Node{source}}}); err != nil {
		t.Fatal(err)
	}
	nodeInput := input
	nodeInput.RequestID = uid(25)
	nodeInput.Parts = append([]agent.PromptPart(nil), input.Parts...)
	nodeInput.Parts[1].NodeID = uid(99)
	nodeInput.MediaOptions = &agent.MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{CanvasID: uid(21), SelectedNodeIDs: []string{}}}
	request("POST", "/api/v1/agent/runs", token, nodeInput, 409)
	nodeInput.Parts[1].NodeID = source.ID
	request("POST", "/api/v1/agent/runs", token, nodeInput, 202)
	t.Run("single call canvas text", func(t *testing.T) {
		msg := "canvas-text-fixture"
		req := agent.Input{
			CanvasText: true, RequestID: uid(218), ModelID: model.ID,
			ModelRevision: input.ModelRevision, Text: msg,
			Parts: []agent.PromptPart{{Type: "text", Text: msg}}, PluginIDs: &[]string{},
			MediaOptions: &agent.MediaOptions{PermissionMode: "manual",
				Context: &canvas.AgentContext{CanvasID: uid(21)}}}
		estimate := credits.EstimateInput{
			AgentBudget: true, CanvasText: true, AgentRequestID: req.RequestID,
			AgentPromptLength: len(msg), ReferenceCount: imagePtr(0),
			Input: credits.QuoteInput{
				ModelID: req.ModelID, TemplateRevision: req.ModelRevision,
				ScopeID: "personal:composer-user"}}
		var q credits.Estimate
		if err := json.Unmarshal(request("POST", "/api/v1/credit-estimates", token, estimate, 200), &q); err != nil ||
			q.Calls != 1 || q.BudgetPreview == "" {
			t.Fatal("single call quote", q.Calls, err)
		}
		req.BudgetPreview = q.BudgetPreview
		bad := req
		bad.PluginIDs = &[]string{"unexpected"}
		request("POST", "/api/v1/agent/runs", token, bad, 400)
		var accepted agent.Run
		if err := json.Unmarshal(request("POST", "/api/v1/agent/runs", token, req, 202), &accepted); err != nil {
			t.Fatal(err)
		}
		if err := service.Execute(ctx, accepted.ID); err != nil {
			t.Fatal(err)
		}
		var detail agent.Detail
		detailPath := "/api/v1/agent/requests/" + req.RequestID + "?canvasId=" + uid(21)
		rawDetail := request("GET", detailPath, token, nil, 200)
		if err := json.Unmarshal(rawDetail, &detail); err != nil || detail.Run.Status != "succeeded" {
			t.Fatal("canvas text result", detail.Run.Status, detail.Run.ErrorCode, err)
		}
	})
	t.Run("canvas image reverse prompt", func(t *testing.T) {
		const marker = "[ImageTool:v1:reverse-prompt]\n"
		selection := &canvas.AgentContext{CanvasID: uid(21), SelectedNodeIDs: []string{source.ID}}
		reverse := agent.Input{
			ImageToolID:   "reverse-prompt",
			RequestID:     uid(82),
			ModelID:       model.ID,
			ModelRevision: input.ModelRevision,
			Text:          marker + "[image 1]",
			Parts: []agent.PromptPart{
				{Type: "text", Text: marker},
				{Type: "image", NodeID: source.ID, AssetID: asset.ID},
			},
			MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Context: selection},
		}
		invalid := reverse
		invalid.Text = "replacement instructions"
		request("POST", "/api/v1/agent/runs", token, invalid, 400)
		noVision := reverse
		noVision.ModelID, noVision.ModelRevision = textModel.ID, textInput.ModelRevision
		request("POST", "/api/v1/agent/runs", token, noVision, 400)
		var accepted agent.Run
		if e := json.Unmarshal(request("POST", "/api/v1/agent/runs", token, reverse, 202), &accepted); e != nil {
			t.Fatal(e)
		}
		before := vision.Load()
		if e := service.Execute(ctx, accepted.ID); e != nil {
			t.Fatal(e)
		}
		public := request("GET", "/api/v1/agent/runs/"+accepted.ID+"?canvasId="+uid(21), token, nil, 200)
		if !privateReverse.Load() || vision.Load() != before+1 || !strings.Contains(string(public), "已读取附件") ||
			strings.Contains(string(public), "请根据提供的参考图片反推") {
			var info agent.Detail
			_ = json.Unmarshal(public, &info)
			t.Fatalf(
				"reverse prompt frozen=%v pixels=%d status=%v code=%v messages=%d",
				privateReverse.Load(),
				vision.Load()-before,
				info.Run.Status,
				info.Run.ErrorCode,
				len(info.Messages),
			)
		}
	})
	// Real tool consumption keeps explicit image order in the review proposal,
	// without queueing a generation before approval.
	var blueData bytes.Buffer
	blue := image.NewRGBA(image.Rect(0, 0, 32, 32))
	for x := 0; x < 32; x++ {
		for y := 0; y < 32; y++ {
			blue.Set(x, y, color.RGBA{R: 30, G: 80, B: 240, A: 255})
		}
	}
	_ = png.Encode(&blueData, blue)
	var second assets.Asset
	json.Unmarshal(upload("/api/v1/agent/images/upload", token, uid(30), "second.png", blueData.Bytes(), 201), &second)
	mediaInput := agent.Input{RequestID: uid(31), ModelID: model.ID, ModelRevision: fmt.Sprintf("chat-v1:%d", model.Version), Text: "生成[image 2]和[image 1]", ImageOrder: imagePtr([]string{second.ID, asset.ID}), Parts: []agent.PromptPart{{Type: "text", Text: "生成"}, {Type: "image", AssetID: asset.ID}, {Type: "text", Text: "和"}, {Type: "image", AssetID: second.ID}}, MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Image: &agent.MediaSelection{ID: imageModel.ID, Revision: revision}}}
	var mediaRun agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", token, mediaInput, 202), &mediaRun)
	// The exact order is part of idempotency and must match the text projection.
	altered := mediaInput
	altered.ImageOrder = imagePtr([]string{asset.ID, second.ID})
	altered.Text = "生成[image 1]和[image 2]"
	request("POST", "/api/v1/agent/runs", token, altered, 409)
	altered.RequestID = uid(32)
	altered.Text = mediaInput.Text
	request("POST", "/api/v1/agent/runs", token, altered, 400)
	altered.ImageOrder = imagePtr([]string{second.ID, second.ID})
	request("POST", "/api/v1/agent/runs", token, altered, 400)
	// Reducing the published limit rejects new input but preserves the accepted snapshot.
	low := config
	low.MaxImages = imagePtr(1)
	model, err = modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: model.Version, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &low})
	if err != nil {
		t.Fatal(err)
	}
	excess := mediaInput
	excess.RequestID = uid(33)
	reprice(model.ID)
	excess.ModelRevision = fmt.Sprintf("chat-v1:%d", model.Version)
	request("POST", "/api/v1/agent/runs", token, excess, 400)
	db.ORM.Table("agent_runs").Where("request_id = ?", excess.RequestID).Count(&count)
	if count != 0 {
		t.Fatal("over-limit input persisted")
	}
	proposeMedia.Store(true)
	err = service.Execute(ctx, mediaRun.ID)
	proposeMedia.Store(false)
	if err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(pixelOrder.Load()); got != "[blue orange]" {
		t.Fatal("pixel order mismatch", got)
	}
	var orderedDetail agent.Detail
	json.Unmarshal(request("GET", "/api/v1/agent/runs/"+mediaRun.ID, token, nil, 200), &orderedDetail)
	if !strings.Contains(string(mustComposerJSON(orderedDetail)), `"imageOrder":["`+second.ID+`","`+asset.ID+`"]`) {
		t.Fatal("history order missing")
	}
	model, err = modelService.SaveModel(ctx, model.ID, models.ModelInput{Version: model.Version, ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: model.Name, Enabled: &enabled, ChatConfig: &config})
	if err != nil {
		t.Fatal(err)
	}
	reprice(model.ID)
	single, err := modelService.SaveModel(ctx, "", models.ModelInput{
		ConnectionID: connection.ID, TemplateID: models.ChatTemplateID,
		Name: "单图测试模型", Enabled: &enabled,
		UpstreamModel: imagePtr("composer-vision-single"), ChatConfig: &low})
	if err != nil {
		t.Fatal(err)
	}
	listFixture(t, pricing, "composer-admin", single.ID, 0)
	requests, err := service.MediaRequests(ctx, "composer-user", mediaRun.SessionID)
	if err != nil || len(requests) != 1 || len(requests[0].InputAssetIDs) != 2 || requests[0].InputAssetIDs[0] != second.ID || requests[0].InputAssetIDs[1] != asset.ID || requests[0].GenerationTaskID != nil || requests[0].Status != "pending" {
		t.Fatal("explicit image inputs not consumed by proposal", requests, err)
	}
	// A second two-image turn must not send four images with history.
	if _, err := service.Stop(ctx, "composer-user", mediaRun.ID); err != nil {
		t.Fatal(err)
	}
	followup := mediaInput
	followup.RequestID = uid(40)
	followup.SessionID = mediaRun.SessionID
	followup.ExpectedRevision = mediaRun.Turn
	followup.ModelRevision = fmt.Sprintf("chat-v1:%d", model.Version)
	var next agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", token, followup, 202), &next)
	if err := service.Execute(ctx, next.ID); err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(pixelOrder.Load()); got != "[blue orange]" {
		t.Fatal("history exceeded image budget", got)
	}
	// A text model follows the selected generator's four-reference limit.
	many := []agent.PromptPart{}
	for i := 0; i < 5; i++ {
		var extra assets.Asset
		json.Unmarshal(upload("/api/v1/agent/images/upload", token, uid(50+i), fmt.Sprintf("extra%d.png", i), blueData.Bytes(), 201), &extra)
		many = append(many, agent.PromptPart{Type: "image", AssetID: extra.ID})
	}
	textLimit := textInput
	textLimit.RequestID = uid(60)
	textLimit.Parts = many
	textLimit.Text = "[image 1][image 2][image 3][image 4][image 5]"
	request("POST", "/api/v1/agent/runs", token, textLimit, 400)
	textLimit.Parts = many[:4]
	textLimit.Text = "[image 1][image 2][image 3][image 4]"
	request("POST", "/api/v1/agent/runs", token, textLimit, 202)
	t.Run("attachment policy", func(t *testing.T) {
		// A channel with no overrides follows live policy without a model save.
		inherited := config
		inherited.MaxImages = nil
		external := "composer-inherited"
		channel, err := modelService.SaveModel(
			ctx,
			"",
			models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID,
				Name: "继承附件限制", Enabled: &enabled, UpstreamModel: &external, ChatConfig: &inherited},
		)
		if err != nil || channel.ChatConfig.MaxImages != nil || channel.ChatConfig.MaxDocuments != nil {
			t.Fatal("save materialized defaults", err)
		}
		listFixture(t, pricing, "composer-admin", channel.ID, 0)
		catalogItem := func(id string) models.ChatModel {
			t.Helper()
			var catalog struct {
				Models []models.ChatModel `json:"models"`
			}
			if err := json.Unmarshal(request("GET", "/api/v1/agent/models", token, nil, 200), &catalog); err != nil {
				t.Fatal(err)
			}
			for _, item := range catalog.Models {
				if item.ID == id {
					return item
				}
			}
			t.Fatal("missing model", id)
			return models.ChatModel{}
		}
		initial := catalogItem(channel.ID)
		if initial.MaxImages != 8 ||
			initial.DocumentLimits != (models.DocumentLimits{Count: 10, SingleMB: 20, TotalMB: 50}) {
			t.Fatal("incorrect platform defaults", initial)
		}
		// Keep real sizes on disk and in PostgreSQL while extracting very little text.
		paddedDoc := func(size int) []byte {
			var body bytes.Buffer
			writer := zip.NewWriter(&body)
			xml, _ := writer.Create("word/document.xml")
			_, _ = xml.Write(
				[]byte(
					`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
						`<w:t>brief</w:t></w:document>`,
				),
			)
			padding, _ := writer.CreateHeader(&zip.FileHeader{Name: "word/media/padding", Method: zip.Store})
			_, _ = padding.Write(make([]byte, size))
			if err := writer.Close(); err != nil {
				t.Fatal(err)
			}
			return body.Bytes()
		}
		files := []assets.AgentFile{file}
		for i, size := range []int{600 << 10, 600 << 10, 10, 10, 1 << 20} {
			var next assets.AgentFile
			if err := json.Unmarshal(
				upload("/api/v1/agent/files/upload", token, uid(110+i), "file.docx", paddedDoc(size), 201),
				&next,
			); err != nil {
				t.Fatal(err)
			}
			files = append(files, next)
		}
		var original platform.Setting
		if err := db.ORM.First(&original, "key = ?", "runtime_policy").Error; err != nil {
			t.Fatal(err)
		}
		defer func() {
			if err := db.ORM.Save(&original).Error; err != nil {
				t.Error(err)
			}
		}()
		policy := platform.Defaults()
		policy.Resource.AgentImages, policy.Resource.AgentDocuments = 6, 5
		policy.Resource.AgentDocumentMB, policy.Resource.AgentDocumentsMB = 1, 1
		if err := db.ORM.Model(&platform.Setting{}).
			Where("key = ?", "runtime_policy").
			Update("value", string(mustComposerJSON(policy))).Error; err != nil {
			t.Fatal(err)
		}
		current := catalogItem(channel.ID)
		if current.Revision != initial.Revision || current.MaxImages != 6 ||
			current.DocumentLimits != (models.DocumentLimits{Count: 5, SingleMB: 1, TotalMB: 1}) ||
			catalogItem(model.ID).MaxImages != 2 {
			t.Fatal("incorrect resolved policy", current)
		}
		upload("/api/v1/agent/files/upload", token, uid(120), "oversize.docx", paddedDoc(1<<20), 400)
		build := func(n int, indexes ...int) agent.Input {
			in := agent.Input{
				RequestID:     uid(n),
				ModelID:       channel.ID,
				ModelRevision: initial.Revision,
				Text:          "读取",
				Parts:         []agent.PromptPart{{Type: "text", Text: "读取"}},
			}
			for _, index := range indexes {
				in.Parts = append(in.Parts, agent.PromptPart{Type: "file", FileID: files[index].ID})
				in.Text += fmt.Sprintf("[file %d]", index+1)
			}
			return in
		}
		estimate := credits.EstimateInput{
			AgentBudget:    true,
			ReferenceCount: imagePtr(0),
			Input: credits.QuoteInput{
				ScopeID:          "personal:composer-user",
				ModelID:          channel.ID,
				TemplateRevision: initial.Revision,
			},
		}
		estimate.AgentFileIDs = []string{files[1].ID, files[2].ID}
		if response := request(
			"POST",
			"/api/v1/credit-estimates",
			token,
			estimate,
			400,
		); !bytes.Contains(
			response,
			[]byte("agent_document_limit"),
		) {
			t.Fatal("budget preview ignored document limits", string(response))
		}
		estimate.AgentFileIDs = []string{files[1].ID, files[1].ID}
		// Repeated references are one document for the priced channel.
		request("POST", "/api/v1/credit-estimates", token, estimate, 200)
		estimate.AgentFileIDs = []string{uid(999)}
		request("POST", "/api/v1/credit-estimates", token, estimate, 400)
		big := build(121, 5)
		big.Text = "读取[file 1]"
		for _, bad := range []agent.Input{big, build(122, 0, 1, 2)} {
			if response := request(
				"POST",
				"/api/v1/agent/runs",
				token,
				bad,
				400,
			); !bytes.Contains(
				response,
				[]byte("agent_document_limit"),
			) {
				t.Fatalf("unexpected rejection %s", response)
			}
		}
		policy.Resource.AgentDocumentsMB = 2
		policy.Resource.AgentDocuments = 4
		if err := db.ORM.Model(&platform.Setting{}).
			Where("key = ?", "runtime_policy").
			Update("value", string(mustComposerJSON(policy))).Error; err != nil {
			t.Fatal(err)
		}
		five := build(123, 0, 1, 2, 3, 4, 1)
		if response := request(
			"POST",
			"/api/v1/agent/runs",
			token,
			five,
			400,
		); !bytes.Contains(
			response,
			[]byte("agent_document_limit"),
		) {
			t.Fatalf("unexpected rejection %s", response)
		}
		var count int64
		if err := db.ORM.Model(&agent.Run{}).
			Where("request_id IN ?", []string{uid(121), uid(122), uid(123)}).
			Count(&count).Error; err != nil ||
			count != 0 {
			t.Fatal("rejected files created runs", count, err)
		}
		inherited.MaxDocuments = imagePtr(5)
		channel, err = modelService.SaveModel(
			ctx,
			channel.ID,
			models.ModelInput{
				Version:      channel.Version,
				ConnectionID: connection.ID,
				TemplateID:   models.ChatTemplateID,
				Name:         channel.Name,
				Enabled:      &enabled,
				ChatConfig:   &inherited,
			},
		)
		if err != nil {
			t.Fatal(err)
		}
		reprice(channel.ID)
		five.ModelRevision = catalogItem(channel.ID).Revision
		request("POST", "/api/v1/agent/runs", token, five, 202)
	})
	if os.Getenv("AGENT_COMPOSER_UI") != "" {
		if os.Getenv("AGENT_COMPOSER_UI") != "127.0.0.1:18195" {
			t.Fatal("loopback fixture only")
		}
		if err := queue.Start(context.Background()); err != nil {
			t.Fatal(err)
		}
		defer queue.StopAndCancel(context.Background())
		server := &http.Server{Addr: "127.0.0.1:18195", Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.ListenAndServe()
		t.Log("AGENT_COMPOSER_UI_READY")
		timer := time.NewTimer(25 * time.Minute)
		defer timer.Stop()
		<-timer.C
	}
}

func mustComposerJSON(value any) []byte {
	data, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	return data
}

// The fixture must never dispatch a generation request to a real supplier.
var apimartComposerClient = apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
	return nil, fmt.Errorf("composer fixture generation disabled")
})}}
