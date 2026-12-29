package httpapitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	stdimage "image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestScriptNodesIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 2 * time.Minute
	if os.Getenv("SCRIPT_TEST_UI") != "" {
		timeout = 30 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal("repeated migration failed", err)
	}
	uid := func() string {
		var b [16]byte
		if _, err := rand.Read(b[:]); err != nil {
			t.Fatal(err)
		}
		b[6], b[8] = b[6]&15|64, b[8]&63|128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	user, other := "script-"+uid(), "script-other-"+uid()
	hash, err := auth.HashPassword("Script fixture 123!")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{user, other} {
		if err = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	publicURL := "http://127.0.0.1:3137"
	if os.Getenv("SCRIPT_TEST_UI") != "" {
		publicURL = "http://127.0.0.1:3142"
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, token, err := accounts.Login(ctx, user+"@example.test", "Script fixture 123!")
	if err != nil {
		t.Fatal(err)
	}
	_, otherToken, err := accounts.Login(ctx, other+"@example.test", "Script fixture 123!")
	if err != nil {
		t.Fatal(err)
	}
	canvases := canvas.New(db.ORM)
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	canvasapi.Register(router, accounts, canvases)
	request := func(method, path string, body any, session string, want int) []byte {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	assetIDs := []string{uid(), uid(), uid()}
	for i, id := range assetIDs {
		owner := user
		if i == 2 {
			owner = other
		}
		if err = db.ORM.Table("image_assets").Create(map[string]any{"id": id, "user_id": owner, "storage_key": id + ".png", "content_type": "image/png", "byte_size": 128, "width": 64, "height": 64}).Error; err != nil {
			t.Fatal(err)
		}
	}
	id, nodeID, imageID, page := uid(), uid(), uid(), uid()
	base := "/api/v1/canvases/" + id
	request("PUT", base, map[string]string{"name": "脚本验收"}, token, 201)
	var lease canvas.Lease
	if err = json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: page}, token, 200), &lease); err != nil {
		t.Fatal(err)
	}
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	assetID := uid()
	promptsMode := "prompts"
	document := &canvas.ScriptDocument{
		SchemaVersion: 1, Revision: 1, Brief: "车站的告别", Style: "自然光",
		Assets: []canvas.ScriptAsset{{ID: assetID, Kind: "character", Name: "旅人", Description: "握着手提箱", AssetID: assetIDs[0], ImageNodeID: imageID}},
		Shots:  []canvas.ScriptShot{{ID: uid(), Duration: 5, Description: "旅人走入车站", ShotSize: "全景", Lighting: "月光", Dialogue: "", Sound: "脚步声", Camera: "推进", AssetIDs: []string{assetID}, ImagePrompt: "已有图片提示词", VideoPrompt: "已有视频提示词", Composed: false}},
		Draft:  &canvas.ScriptDraftRequest{RequestID: uid(), ModelID: uid(), ModelRevision: "fixture-v1", Text: "将故事整理为镜头", BaseRevision: 1, Mode: &promptsMode},
	}
	document.Draft.ShotIDs = []string{document.Shots[0].ID}
	script := canvas.Node{ID: nodeID, Type: "script", SchemaVersion: 1, Name: "脚本", Size: canvas.Size{Width: 420, Height: 260}, Data: canvas.Data{Script: document}}
	image := canvas.Node{ID: imageID, Type: "image", SchemaVersion: 1, Name: "参考图", Size: canvas.Size{Width: 240, Height: 240}, Data: canvas.Data{AssetID: assetIDs[0]}}
	batch := canvas.Batch{Access: access, RequestID: uid(), Nodes: canvas.NodeBatch{Create: []canvas.Node{script, image}}}
	var saved canvas.BatchResult
	if err = json.Unmarshal(request("POST", base+"/batch", batch, token, 200), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Canvas.Revision != 1 {
		t.Fatal("script batch did not commit")
	}
	findScript := func(nodes []canvas.Node) canvas.Node {
		t.Helper()
		for _, node := range nodes {
			if node.ID == nodeID {
				return node
			}
		}
		t.Fatal("script missing")
		return canvas.Node{}
	}
	returned := findScript(saved.Nodes.Created)
	if !reflect.DeepEqual(returned.Data.Script, document) || len(returned.ScriptAssets) != 1 || returned.ScriptAssets[0].ID != assetIDs[0] || returned.ScriptAssets[0].URL != "/api/v1/image-assets/"+assetIDs[0] {
		t.Fatal("script save receipt lost document or authorized asset metadata")
	}
	request("POST", base+"/batch", batch, token, 200)
	request("GET", base+"/save-requests/"+batch.RequestID, nil, token, 200)
	request("GET", base, nil, otherToken, 404)
	request("POST", base+"/batch", batch, otherToken, 404)
	request("GET", base+"/save-requests/"+batch.RequestID, nil, otherToken, 404)
	var loaded canvas.Document
	if err = json.Unmarshal(request("GET", base, nil, token, 200), &loaded); err != nil || !reflect.DeepEqual(findScript(loaded.Nodes).Data.Script, document) {
		t.Fatal("script read did not roundtrip", err)
	}
	assertStored := func(revision int64, expected *canvas.ScriptDocument) {
		t.Helper()
		var row struct {
			Revision int64
			Name     string
		}
		if err := db.ORM.Table("canvases").Select("revision,name").Where("id=?", id).Take(&row).Error; err != nil || row.Revision != revision || row.Name != "脚本验收" {
			t.Fatal("canvas revision/name changed unexpectedly", err)
		}
		var data string
		if err := db.ORM.Table("canvas_nodes").Select("data").Where("canvas_id=? AND id=?", id, nodeID).Scan(&data).Error; err != nil {
			t.Fatal(err)
		}
		var stored canvas.Data
		if err := json.Unmarshal([]byte(data), &stored); err != nil || !reflect.DeepEqual(stored.Script, expected) || strings.Contains(data, "/api/") || strings.Contains(data, "scriptAssets") {
			t.Fatal("persistent script changed or contains read projection", err)
		}
		var count int64
		if err := db.ORM.Table("canvas_save_requests").Where("canvas_id=?", id).Count(&count).Error; err != nil || count != revision {
			t.Fatal("save receipts duplicated or partial commit", err)
		}
	}
	assertStored(1, document)
	var refs int64
	if err = db.ORM.Table("canvas_node_assets").Where("canvas_id=? AND node_id=? AND asset_id=?", id, nodeID, assetIDs[0]).Count(&refs).Error; err != nil || refs != 1 {
		t.Fatal("script asset reference not indexed", err)
	}
	clone := func() *canvas.ScriptDocument {
		raw, _ := json.Marshal(document)
		var d canvas.ScriptDocument
		if err := json.Unmarshal(raw, &d); err != nil {
			t.Fatal(err)
		}
		return &d
	}
	update := func(d *canvas.ScriptDocument) canvas.Batch {
		return canvas.Batch{Access: access, RequestID: uid(), BaseRevision: 1, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: d}}}}}}
	}
	for _, test := range []struct {
		name   string
		mutate func(*canvas.ScriptDocument)
	}{
		{"unknown draft mode", func(d *canvas.ScriptDocument) { value := "replace"; d.Draft.Mode = &value }},
		{"empty draft mode", func(d *canvas.ScriptDocument) { value := ""; d.Draft.Mode = &value }},
		{"missing target shots", func(d *canvas.ScriptDocument) { d.Draft.ShotIDs = nil }},
		{"unknown target shot", func(d *canvas.ScriptDocument) { d.Draft.ShotIDs = []string{uid()} }},
		{"asset is not target shot", func(d *canvas.ScriptDocument) { d.Draft.ShotIDs = []string{assetID} }},
		{"duplicate target shots", func(d *canvas.ScriptDocument) { d.Draft.ShotIDs = append(d.Draft.ShotIDs, d.Draft.ShotIDs[0]) }},
		{"assets mode cannot target shots", func(d *canvas.ScriptDocument) { value := "assets"; d.Draft.Mode = &value }},
		{"default full cannot target shots", func(d *canvas.ScriptDocument) { d.Draft.Mode = nil }},
	} {
		t.Run(test.name, func(t *testing.T) {
			draft := clone()
			test.mutate(draft)
			request("POST", base+"/batch", update(draft), token, 400)
			assertStored(1, document)
		})
	}
	// Explicit empty targets must not disappear through omitempty before the
	// HTTP decoder can enforce the full/assets contract.
	for _, mode := range []string{"full", "assets", "prompts"} {
		raw, _ := json.Marshal(update(clone()))
		var submitted map[string]any
		_ = json.Unmarshal(raw, &submitted)
		draft := submitted["nodes"].(map[string]any)["update"].([]any)[0].(map[string]any)["changes"].(map[string]any)["data"].(map[string]any)["script"].(map[string]any)["draft"].(map[string]any)
		draft["mode"], draft["shotIds"] = mode, []string{}
		request("POST", base+"/batch", submitted, token, 400)
		assertStored(1, document)
	}
	invalid := clone()
	invalid.Shots = nil
	bad := update(invalid)
	newText := canvas.Node{ID: uid(), Type: "text", SchemaVersion: 1, Name: "不得部分保存", Size: canvas.Size{Width: 350, Height: 180}, Data: canvas.Data{Text: "temporary"}}
	bad.Nodes.Create = []canvas.Node{newText}
	request("POST", base+"/batch", bad, token, 400)
	assertStored(1, document)
	var count int64
	if err = db.ORM.Table("canvas_nodes").Where("canvas_id=? AND id=?", id, newText.ID).Count(&count).Error; err != nil || count != 0 {
		t.Fatal("invalid graph partially saved", err)
	}
	foreign := clone()
	foreign.Assets[0].AssetID = assetIDs[2]
	request("POST", base+"/batch", update(foreign), token, 400)
	// Read-only projections and unexpected document fields cannot be submitted.
	projected := script
	projected.ID, projected.ScriptAssets = uid(), []canvas.Asset{{ID: assetIDs[2]}}
	request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(), BaseRevision: 1, Nodes: canvas.NodeBatch{Create: []canvas.Node{projected}}}, token, 400)
	unknownRaw, _ := json.Marshal(update(clone()))
	var unknown map[string]any
	_ = json.Unmarshal(unknownRaw, &unknown)
	unknown["nodes"].(map[string]any)["update"].([]any)[0].(map[string]any)["changes"].(map[string]any)["data"].(map[string]any)["script"].(map[string]any)["url"] = "https://untrusted.example/asset.png"
	request("POST", base+"/batch", unknown, token, 400)
	assertStored(1, document)
	// Force a failure after the row update to prove data, references, revision
	// and receipt roll back together, then retry the exact original request.
	changed := clone()
	changed.Revision, changed.Assets[0].AssetID = 2, assetIDs[1]
	assetsMode := "assets"
	changed.Draft.Mode, changed.Draft.ShotIDs = &assetsMode, nil
	rollback := update(changed)
	trigger := "script_ref_" + strings.ReplaceAll(uid(), "-", "")
	function := trigger + "_fn"
	if err = db.ORM.Exec("CREATE FUNCTION " + function + "() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.node_id = '" + nodeID + "'::uuid THEN RAISE EXCEPTION 'script reference fixture'; END IF; RETURN NEW; END; $$").Error; err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Exec("CREATE TRIGGER " + trigger + " BEFORE INSERT ON canvas_node_assets FOR EACH ROW EXECUTE FUNCTION " + function + "()").Error; err != nil {
		t.Fatal(err)
	}
	defer db.ORM.Exec("DROP TRIGGER IF EXISTS " + trigger + " ON canvas_node_assets")
	defer db.ORM.Exec("DROP FUNCTION IF EXISTS " + function + "() CASCADE")
	request("POST", base+"/batch", rollback, token, 500)
	assertStored(1, document)
	if err = db.ORM.Exec("DROP TRIGGER " + trigger + " ON canvas_node_assets").Error; err != nil {
		t.Fatal(err)
	}
	request("POST", base+"/batch", rollback, token, 200)
	request("POST", base+"/batch", rollback, token, 200)
	assertStored(2, changed)
	if err = db.ORM.Table("canvas_node_assets").Where("canvas_id=? AND node_id=? AND asset_id=?", id, nodeID, assetIDs[0]).Count(&refs).Error; err != nil || refs != 0 {
		t.Fatal("old script asset reference retained", err)
	}
	if err = db.ORM.Table("canvas_node_assets").Where("canvas_id=? AND node_id=? AND asset_id=?", id, nodeID, assetIDs[1]).Count(&refs).Error; err != nil || refs != 1 {
		t.Fatal("replacement script asset not indexed", err)
	}
	stale := update(clone())
	request("POST", base+"/batch", stale, token, 409)
	var takeover canvas.Lease
	page2 := uid()
	_ = json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: page2, Takeover: true}, token, 200), &takeover)
	stale.BaseRevision = 2
	request("POST", base+"/batch", stale, token, 423)
	request("POST", base+"/batch", batch, token, 200)
	fullMode := "full"
	changed.Revision, changed.Draft.Mode = 3, &fullMode
	deletedImage := canvas.Batch{Access: canvas.Access{SessionID: page2, Generation: takeover.Generation}, RequestID: uid(), BaseRevision: 2, Nodes: canvas.NodeBatch{Delete: []string{imageID}, Update: []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: changed}}}}}}
	request("POST", base+"/batch", deletedImage, token, 200)
	assertStored(3, changed)
	// Saving a draft request is inert: it must not create any execution or job.
	for _, table := range []string{"image_tasks", "agent_runs", "river_job"} {
		if err = db.ORM.Table(table).Count(&count).Error; err != nil || count != 0 {
			t.Fatalf("saving script unexpectedly scheduled %s: %v", table, err)
		}
	}
	if addr := os.Getenv("SCRIPT_TEST_UI"); addr != "" {
		if addr != "127.0.0.1:3141" {
			t.Fatal("loopback fixture only")
		}
		modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{43}, 32)))
		if err != nil {
			t.Fatal(err)
		}
		enabled := true
		connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Script browser fixture", Provider: "apimart", APIKey: "script-fixture-key", BaseURL: "https://api.apimart.ai/v1", Enabled: &enabled})
		if err != nil {
			t.Fatal(err)
		}
		for _, template := range []string{"apimart:seedream-4.5", "apimart:seedance-1.5-pro"} {
			if _, err = modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: template, Enabled: &enabled}); err != nil {
				t.Fatal(err)
			}
		}
		local, err := storage.NewLocal(t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		for i, assetID := range assetIDs {
			pic := stdimage.NewRGBA(stdimage.Rect(0, 0, 320, 180))
			for y := 0; y < 180; y++ {
				for x := 0; x < 320; x++ {
					pic.Set(x, y, color.RGBA{uint8((x + i*70) % 255), uint8(y), uint8(110 + i*40), 255})
				}
			}
			var pngBytes bytes.Buffer
			if err = png.Encode(&pngBytes, pic); err != nil {
				t.Fatal(err)
			}
			info, err := local.Put(assetID, pngBytes.Bytes())
			if err != nil {
				t.Fatal(err)
			}
			if err = db.ORM.Table("image_assets").Where("id=?", assetID).Updates(map[string]any{"storage_key": assetID, "width": info.Width, "height": info.Height, "byte_size": info.Size}).Error; err != nil {
				t.Fatal(err)
			}
		}
		images := generation.New(db, modelService, &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
			return nil, errors.New("script fixture does not perform upstream requests")
		})}}, local)
		images.Canvases = canvases
		registerModelRoutes(router, accounts, modelService)
		mediaapi.Register(router, accounts, images)
		llmConnection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Script LLM fixture", Provider: "openai-compatible", BaseURL: "https://llm.example.test/v1", APIKey: "script-llm-fixture", Enabled: &enabled})
		if err != nil {
			t.Fatal(err)
		}
		for _, profile := range []string{"openai-chat-v1", "deepseek-chat-v1", "gemini-native-v1"} {
			upstream := "gpt-6.1-sol"
			if profile == "deepseek-chat-v1" {
				upstream = "deepseek-v4.1-flash"
			}
			if profile == "gemini-native-v1" {
				upstream = "gemini-4-argon"
			}
			window, output := 128000, 8192
			config := models.ChatConfig{CompatibilityProfile: profile, MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default", CapabilitySource: "isolated browser fixture"}
			if profile == "openai-chat-v1" || profile == "gemini-native-v1" {
				config.AllowScript = true
				limit := 16
				config.SupportsImages = true
				config.MaxImages = &limit
			}
			if profile == "gemini-native-v1" {
				limit := 2
				config.SupportsVideos = true
				config.MaxVideos = &limit
			}
			if _, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: llmConnection.ID, TemplateID: models.ChatTemplateID, Name: upstream, Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config}); err != nil {
				t.Fatal(err)
			}
		}
		runtimePath, err := filepath.Abs("../../../../agent-runtime/dist/index.js")
		if err != nil {
			t.Fatal(err)
		}
		agentService, err := agent.New(db, modelService, "node", runtimePath, "")
		if err != nil {
			t.Fatal(err)
		}
		// Optional browser execution uses the real queue/runtime with an isolated
		// mock transport. It can never send a paid supplier request.
		if runner := os.Getenv("SCRIPT_TEST_UI_RUNNER"); runner == "mock" || runner == "mock-native" {
			agentService.Media = images
			canvases.ScriptResult = agentService.ResolveScriptResult
			agentService.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
				payload, err := io.ReadAll(req.Body)
				if err != nil {
					return nil, err
				}
				if strings.HasSuffix(req.URL.Path, ":generateContent") {
					if !bytes.Contains(payload, []byte(`"mimeType":"video/mp4"`)) {
						return nil, errors.New("fixture expects original video")
					}
					result := `{"style":"写实","assets":[],"shots":[{"duration":2,"description":"原生视频画面与音轨联合分析","shotSize":"全景","lighting":"自然光","dialogue":"测试音轨","sound":"440Hz 测试音轨","camera":"固定","sourceVideoIndex":1,"sourceStart":0,"sourceEnd":2,"assetKeys":[]}]}`
					body := map[string]any{"candidates": []any{map[string]any{"finishReason": "STOP", "content": map[string]any{"parts": []any{map[string]any{"text": result}}}}}, "usageMetadata": map[string]int{"promptTokenCount": 300, "candidatesTokenCount": 100, "totalTokenCount": 400}}
					return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(mustJSONBytes(body))), Header: http.Header{"Content-Type": []string{"application/json"}}}, nil
				}
				if !bytes.Contains(payload, []byte("data:image/jpeg;base64,")) {
					return nil, errors.New("fixture expects real visual pixels")
				}
				result := `{"style":"写实","assets":[],"shots":[{"duration":5,"description":"根据图片与视频参考建立场景","shotSize":"全景","lighting":"自然光","dialogue":"","sound":"","camera":"推进","assetKeys":[]},{"duration":4,"description":"按视频时序呈现主体动作","shotSize":"中景","lighting":"自然光","dialogue":"","sound":"","camera":"跟随","assetKeys":[]}]}`
				stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{"content": result}, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "stop"}}}))
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
			})}
			queue, err := jobs.NewWithQueues(db, slog.New(slog.NewTextHandler(io.Discard, nil)), jobs.Registration{Queue: "agents", Register: agentService.Register})
			if err != nil {
				t.Fatal(err)
			}
			agentService.Queue = queue
			if err := queue.Start(ctx); err != nil {
				t.Fatal(err)
			}
			defer queue.Stop(context.Background())
		}
		agentapi.Register(router, accounts, agentService)
		uiDocument := clone()
		uiDocument.Revision, uiDocument.Draft = 3, nil
		for _, description := range []string{"旅人停下脚步，回望车站", "列车驶入月光下的站台", "旅人登上列车，向窗外挥手"} {
			shot := uiDocument.Shots[0]
			shot.ID, shot.Description = uid(), description
			uiDocument.Shots = append(uiDocument.Shots, shot)
		}
		secondImage := image
		secondImage.ID, secondImage.Name, secondImage.Data.AssetID, secondImage.Position.X = uid(), "场景参考", assetIDs[1], 600
		image.Position.X, image.Position.Y = 600, 240
		// Owned fixture resources stand in for archived outputs for browser version
		// editing checks. No upstream task or billing request is manufactured.
		uiView := &canvas.ScriptView{Mode: "script", HiddenColumns: []string{}, Filters: []canvas.ScriptTableFilter{}, OutputBindings: []canvas.ScriptOutputBinding{{NodeID: image.ID, ShotID: uiDocument.Shots[0].ID, Kind: "image"}, {NodeID: secondImage.ID, ShotID: uiDocument.Shots[0].ID, Kind: "image"}}}
		uiAccess := canvas.Access{SessionID: page2, Generation: takeover.Generation}
		uiBatch := canvas.Batch{Access: uiAccess, RequestID: uid(), BaseRevision: 3, Nodes: canvas.NodeBatch{Create: []canvas.Node{image, secondImage}, Update: []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: uiDocument, ScriptView: uiView}}}}}}
		if videoFile := os.Getenv("SCRIPT_TEST_UI_VIDEO_FILE"); videoFile != "" {
			data, err := os.ReadFile(videoFile)
			if err != nil {
				t.Fatal(err)
			}
			uploads := &assets.Service{DB: db.ORM, Storage: local}
			uploads.Canvases = canvases
			asset, err := uploads.UploadMedia(ctx, user, assets.MediaUploadInput{RequestID: uid(), CanvasID: id, CanvasRevision: 3, SessionID: page2, LeaseGeneration: takeover.Generation, Kind: "video", Purpose: "upload"}, data)
			if err != nil {
				t.Fatal(err)
			}
			uiBatch.Nodes.Create = append(uiBatch.Nodes.Create, canvas.Node{ID: uid(), Type: "video", SchemaVersion: 1, Name: "动作参考", Position: canvas.Point{X: 600, Y: 550}, Size: canvas.Size{Width: 360, Height: 240}, Data: canvas.Data{AssetID: asset.ID}})
		}
		if _, err = canvases.Save(ctx, user, id, uiBatch); err != nil {
			t.Fatal(err)
		}
		if err = canvases.Release(ctx, user, id, uiAccess); err != nil {
			t.Fatal(err)
		}
		listener, err := net.Listen("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go func() { _ = server.Serve(listener) }()
		fixturePath := os.Getenv("SCRIPT_TEST_UI_INFO")
		if fixturePath == "" || os.Getenv("SCRIPT_TEST_UI_STOP") == "" {
			t.Fatal("SCRIPT_TEST_UI_INFO and SCRIPT_TEST_UI_STOP are required")
		}
		fixture, err := json.MarshalIndent(map[string]any{"email": user + "@example.test", "password": "Script fixture 123!", "canvasId": id, "nodeId": nodeID, "imageIds": []string{imageID, secondImage.ID}, "apiURL": "http://" + addr, "publicURL": publicURL}, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		if err = os.MkdirAll(filepath.Dir(fixturePath), 0700); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(fixturePath, fixture, 0600); err != nil {
			t.Fatal(err)
		}
		t.Log("SCRIPT_UI_READY", fixturePath)
		for {
			if _, err := os.Stat(os.Getenv("SCRIPT_TEST_UI_STOP")); err == nil {
				break
			}
			select {
			case <-ctx.Done():
				t.Fatal("fixture timeout")
			case <-time.After(250 * time.Millisecond):
			}
		}
	}
}
