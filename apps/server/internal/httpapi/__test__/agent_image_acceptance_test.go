package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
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

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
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
	"opengencanvas.local/server/internal/observability"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

const harnessImageUser = "image-harness@example.test"
const harnessImagePassword = "Image harness fixture 123!"

type imageAcceptanceFixture struct {
	ID              string                      `json:"id"`
	Requirement     agent.ImageRequirementInput `json:"requirement"`
	MismatchedWidth int                         `json:"mismatchedWidth"`
}

type imageAcceptanceHTTP struct {
	handler        http.Handler
	origin         string
	token          string
	other          string
	model          string
	selection      agent.MediaSelection
	video          agent.MediaSelection
	service        *agent.Service
	videoPosts     atomic.Int32
	videoPolls     atomic.Int32
	faultMarker    string
	modelInFlight  chan struct{}
	releaseModel   chan struct{}
	posts          atomic.Int32
	chatCalls      atomic.Int32
	mixedPNGs      map[string][]byte
	mixedPollGate  string
	referencePNG   []byte
	referencePosts atomic.Int32
}

// Only model and generation-provider HTTP are mocked. The fixtures use the same
// authenticated routes and transactions as the client, including canvas save.
func TestAgentImageAcceptanceHTTP(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	data, err := os.ReadFile("../../../../../tests/integration/fixtures/agent-harness/image-acceptance.json")
	imageHarnessMust(t, err)
	var fixture imageAcceptanceFixture
	imageHarnessMust(t, json.Unmarshal(data, &fixture))
	f := setupImageAcceptanceHTTP(t, dsn, fixture)
	canvasSession := ""
	t.Run("canvas_partial", func(t *testing.T) {
		canvasSession = exerciseImageAcceptanceCanvas(t, f, fixture)
	})
	t.Run("standalone_all_pass_and_no_second_batch", func(t *testing.T) {
		before := f.posts.Load()
		input := f.input("a6e00000-0000-4000-8100-000000000002", "harness-standalone-pass", &fixture.Requirement)
		run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", input, 202)
		detail := f.waitRun(t, "/api/v1/agent/runs/"+run.ID, "succeeded")
		rows := f.media(t, run.SessionID, "")
		if len(rows) != 2 || rows[0].ImageAcceptance == nil || rows[1].ImageAcceptance == nil ||
			rows[0].ImageAcceptance.Status != "passed" || rows[1].ImageAcceptance.Status != "passed" {
			t.Fatal("standalone images lack passing checks", mustJSON(rows))
		}
		found := false
		for _, step := range detail.Steps {
			found = found || step.ErrorCode == "image_acceptance_batch_already_submitted"
		}
		if !found || f.posts.Load()-before != 2 {
			t.Fatalf("expected the second batch to be rejected, got %d POSTs", f.posts.Load()-before)
		}
		changed := fixture.Requirement
		changed.Width++
		input.ImageRequirement = &changed
		f.request(t, "POST", "/api/v1/agent/runs", input, f.token, 409)
	})
	t.Run("missing_batch_cannot_succeed", func(t *testing.T) {
		before := f.posts.Load()
		input := f.input("a6e00000-0000-4000-8100-000000000003", "harness-missing", &fixture.Requirement)
		run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", input, 202)
		detail := f.waitRun(t, "/api/v1/agent/runs/"+run.ID, "blocked")
		if detail.Run.ErrorCode != "agent_image_acceptance_incomplete" || f.posts.Load() != before {
			t.Fatalf("missing batch finalized incorrectly: %+v, POSTs=%d", detail.Run, f.posts.Load()-before)
		}
	})
	t.Run("without_requirement", func(t *testing.T) {
		before := f.posts.Load()
		input := f.input("a6e00000-0000-4000-8100-000000000004", "harness-legacy", nil)
		run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", input, 202)
		detail := f.waitRun(t, "/api/v1/agent/runs/"+run.ID, "succeeded")
		rows := f.media(t, run.SessionID, "")
		if detail.ImageRequirement != nil || len(rows) != 1 || rows[0].ImageAcceptance != nil ||
			f.posts.Load()-before != 1 {
			t.Fatal("uncontracted run did not keep the existing single-image behavior")
		}
	})
	t.Run("image_crew", func(t *testing.T) { exerciseImageCrew(t, f) })
	t.Run("video_reference_question", func(t *testing.T) {
		exerciseVideoReferenceQuestion(t, f)
	})
	for _, mode := range []string{"stalled", "repaired", "uncertain", "model-unknown"} {
		t.Run("video_harness_"+mode, func(t *testing.T) { exerciseVideoHarness(t, f, mode) })
	}
	t.Run("packaging_style_question", func(t *testing.T) { exercisePackagingQuestion(t, f) })
	t.Run("ip_suite", func(t *testing.T) { exerciseIPSuite(t, f) })
	if os.Getenv("AGENT_UI_FIXTURE") != "" && canvasSession != "" && !t.Failed() {
		t.Logf("Image Harness UI fixture ready, canvas session %s; sign in as %s", canvasSession, harnessImageUser)
		serveAgentUIFixture(t, f.handler)
	}
}

// This fixture ends after the user chooses a source. Media dispatch is outside this planning request.
func exerciseVideoReferenceQuestion(t *testing.T, f *imageAcceptanceHTTP) {
	t.Helper()
	const cid = "a6e00000-0000-4000-8100-000000000020"
	query := "?canvasId=" + cid
	f.request(t, "PUT", "/api/v1/canvases/"+cid, map[string]string{"name": "参考图澄清"}, f.token, 201)
	text := "准备按原图 A 做两张图和一个视频。先确认视频参考图，告诉我采用哪张，暂不生成。"
	in := f.input("a6e00000-0000-4000-8100-000000000021", text, nil)
	in.MediaOptions.Context = &canvas.AgentContext{CanvasID: cid}
	run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
	path := "/api/v1/agent/runs/" + run.ID + query
	wait := f.waitRun(t, path, "waiting_input")
	if len(wait.Interactions) != 1 || wait.Interactions[0].Status != "pending" ||
		len(f.media(t, run.SessionID, query)) != 0 {
		t.Fatal("expected a pending reference question before media preparation")
	}
	question := wait.Interactions[0]
	answer := agent.InteractionResponse{RequestID: "a6e00000-0000-4000-8100-000000000022",
		ExpectedRevision: question.Revision,
		Answers:          []agent.Answer{{QuestionID: "source", OptionIDs: []string{"shot2"}}}}
	response := "/api/v1/agent/interactions/" + question.ID + "/response" + query
	f.request(t, "POST", response, answer, f.other, 404)
	f.request(t, "POST", response, answer, f.token, 200)
	detail := f.waitRun(t, path, "succeeded")
	if len(detail.Interactions) != 1 || detail.Interactions[0].Status != "answered" ||
		len(f.media(t, run.SessionID, query)) != 0 {
		t.Fatal("expected the answered planning turn to finish without dispatch")
	}
}

func setupImageAcceptanceHTTP(t *testing.T, dsn string, fixture imageAcceptanceFixture) *imageAcceptanceHTTP {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	db, err := database.Open(ctx, dsn)
	imageHarnessMust(t, err)
	t.Cleanup(func() { db.Close() })
	imageHarnessMust(t, database.Migrate(ctx, db))
	var reference bytes.Buffer
	imageHarnessMust(t, png.Encode(&reference, image.NewRGBA(image.Rect(0, 0, 32, 32))))
	f := &imageAcceptanceHTTP{origin: "http://127.0.0.1:3038", referencePNG: reference.Bytes(),
		modelInFlight: make(chan struct{}, 1), releaseModel: make(chan struct{}),
		mixedPNGs: mixedReferencePNGs(t), mixedPollGate: filepath.Join(t.TempDir(), "reloaded")}
	accounts := auth.New(db.ORM, f.origin, nil)
	password, err := auth.HashPassword(harnessImagePassword)
	imageHarnessMust(t, err)
	for _, email := range []string{harnessImageUser, "other-image-harness@example.test"} {
		user := auth.User{ID: email, Email: email, Role: "user", PasswordHash: password}
		imageHarnessMust(t, db.ORM.Create(&user).Error)
		_, token, err := accounts.Login(ctx, email, harnessImagePassword)
		imageHarnessMust(t, err)
		if email == harnessImageUser {
			f.token = token
		} else {
			f.other = token
		}
	}
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{26}, 32)))
	imageHarnessMust(t, err)
	configureImageHarnessModels(t, ctx, ms, f)
	local, err := storage.NewLocal(t.TempDir())
	imageHarnessMust(t, err)
	upstream := f.imageProvider(t, fixture)
	media := generation.New(db, ms, &apimart.Client{HTTP: upstream}, local)
	runtime, err := filepath.Abs("../../../../agent-runtime/dist/index.js")
	imageHarnessMust(t, err)
	service, err := agent.New(db, ms, "node", videoFaultRuntime(t, f, runtime), "")
	imageHarnessMust(t, err)
	f.service = service
	service.Client = f.reasoningProvider(t)
	service.Media = media
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	monitor, err := observability.New(ctx, "serve", db.SQL, logger, "")
	imageHarnessMust(t, err)
	t.Cleanup(monitor.Close)
	queues := map[string]river.QueueConfig{"agents": {MaxWorkers: 4}, "images": {MaxWorkers: 4}}
	queue, err := jobs.NewClient(db, logger, queues, []rivertype.Middleware{monitor},
		jobs.Registration{Register: service.Register}, jobs.Registration{Register: media.Register})
	imageHarnessMust(t, err)
	service.Queue, media.Queue = queue, queue
	imageHarnessMust(t, queue.Start(ctx))
	t.Cleanup(func() { _ = queue.StopAndCancel(context.Background()) })
	router := httpapi.NewObserved(func(context.Context) error { return nil }, logger, monitor, accounts)
	agentapi.Register(router, accounts, service)
	mediaapi.Register(router, accounts, media)
	registerModelRoutes(router, accounts, ms)
	media.Canvases = canvas.New(db.ORM)
	canvasapi.Register(router, accounts, media.Canvases)
	f.handler = router
	return f
}

func configureImageHarnessModels(t *testing.T, ctx context.Context, ms *storefront.Service, f *imageAcceptanceHTTP) {
	t.Helper()
	enabled := true
	chatConn, err := ms.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Image harness chat", Provider: "openai-compatible", BaseURL: "https://chat.example.com/v1",
		APIKey: "mock-harness-chat", Enabled: &enabled})
	imageHarnessMust(t, err)
	upstream, window, maxTokens := "deepseek-fixture", 128000, 8192
	chat, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: chatConn.ID, TemplateID: models.ChatTemplateID,
		Name: "Image harness chat", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &models.ChatConfig{
			CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window,
			MaxOutputTokens: &maxTokens, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{},
			ReasoningEffort: "provider-default"}})
	imageHarnessMust(t, err)
	mediaConn, err := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Image harness upstream",
		Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "mock-harness-image", Enabled: &enabled})
	imageHarnessMust(t, err)
	imageModel, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: mediaConn.ID,
		TemplateID: "apimart:seedream-4.5", Name: "Image harness image", Enabled: &enabled})
	imageHarnessMust(t, err)
	video, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: mediaConn.ID,
		TemplateID: "apimart:seedance-1.5-pro",
		Name:       "Harness video", Enabled: &enabled})
	imageHarnessMust(t, err)
	for _, id := range []string{chat.ID, imageModel.ID, video.ID} {
		publishScenarioModel(t, ms, id)
	}
	f.model = chat.ID
	catalog, err := ms.AgentMediaCatalog(ctx)
	imageHarnessMust(t, err)
	for _, model := range catalog {
		if model.ID == imageModel.ID && model.CanGenerate {
			f.selection = agent.MediaSelection{ID: model.ID, Revision: model.Revision}
		}
		if model.ID == video.ID && model.CanGenerate {
			f.video = agent.MediaSelection{ID: model.ID, Revision: model.Revision}
		}
	}
	if f.video.ID == "" || f.selection.ID == "" {
		t.Fatal("fixture models unavailable")
	}
}

func (f *imageAcceptanceHTTP) imageProvider(t *testing.T, fixture imageAcceptanceFixture) *http.Client {
	t.Helper()
	video, err := os.ReadFile("../../storage/testdata/reference-five-seconds.mp4")
	imageHarnessMust(t, err)
	images := map[string][]byte{}
	for name, width := range map[string]int{"pass": fixture.Requirement.Width, "wrong": fixture.MismatchedWidth} {
		var encoded bytes.Buffer
		imageHarnessMust(t, png.Encode(&encoded, image.NewRGBA(image.Rect(0, 0, width, fixture.Requirement.Height))))
		images[name] = encoded.Bytes()
	}
	return &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		if r.Method == "GET" && r.URL.Host == "media.example.com" && r.Header.Get("Authorization") == "" {
			if r.URL.Path == "/sample.mp4" {
				return imageHarnessReply(bytes.NewReader(video), "video/mp4"), nil
			}
			key := strings.TrimPrefix(r.URL.Path, "/")
			if data := f.mixedPNGs[key]; data != nil {
				return imageHarnessReply(bytes.NewReader(data), "image/png"), nil
			}
			if data := images[key]; data != nil {
				return imageHarnessReply(bytes.NewReader(data), "image/png"), nil
			}
		}
		if r.URL.Host != "api.apimart.ai" || r.Header.Get("Authorization") != "Bearer mock-harness-image" {
			return nil, errors.New("unexpected fixture generation request")
		}
		if r.URL.Path == "/v1/uploads/images" || r.URL.Path == "/v1/videos/generations" ||
			strings.HasPrefix(r.URL.Path, "/v1/tasks/video_") {
			return f.videoUpstream(r)
		}
		if r.Method == "POST" && r.URL.Path == "/v1/images/generations" {
			n := f.posts.Add(1)
			var body struct {
				Prompt string
				Images []string `json:"image_urls"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				return nil, err
			}
			if strings.Contains(body.Prompt, "packaging-question-sample") {
				if len(body.Images) != 0 || strings.Contains(body.Prompt, "Style guidance") {
					return nil, errors.New("packaging brief unexpectedly acquired preset images or rules")
				}
			} else if len(body.Images) > 0 {
				want := "data:image/png;base64," + base64.StdEncoding.EncodeToString(f.referencePNG)
				if len(body.Images) != 1 || body.Images[0] != want {
					return nil, errors.New("generation did not receive the selected reference bytes")
				}
				f.referencePosts.Add(1)
			}
			key := "pass"
			for shot := range f.mixedPNGs {
				if strings.Contains(body.Prompt, shot) {
					key = shot
				}
			}
			if strings.Contains(body.Prompt, "harness-output-wrong") {
				key = "wrong"
			}
			payload := fmt.Sprintf(`{"code":200,"data":[{"task_id":"%s_%d","status":"submitted"}]}`, key, n)
			return imageHarnessReply(strings.NewReader(payload), "application/json"), nil
		}
		if r.Method == "GET" && strings.HasPrefix(r.URL.Path, "/v1/tasks/") {
			id := strings.TrimPrefix(r.URL.Path, "/v1/tasks/")
			key, _, _ := strings.Cut(id, "_")
			payload := fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed",`+
				`"result":{"images":[{"url":["https://media.example.com/%s"]}]}}}`, id, key)
			return imageHarnessReply(strings.NewReader(payload), "application/json"), nil
		}
		return nil, errors.New("unexpected fixture generation endpoint")
	})}
}

func (f *imageAcceptanceHTTP) reasoningProvider(t *testing.T) *http.Client {
	return &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "chat.example.com" {
			return nil, errors.New("unexpected fixture model request")
		}
		f.chatCalls.Add(1)
		var body struct {
			Messages []harnessChatMessage
			Tools    []struct{ Function struct{ Name string } }
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			return nil, err
		}
		mode, toolReceipts := "canvas", 0
		var referencePolicy, packagingCoverage, answered bool
		for _, msg := range body.Messages {
			if msg.Role == "user" && bytes.Contains(msg.Content, []byte("小麋鹿")) {
				mode = "ip-suite"
			}
			if msg.Role == "user" && bytes.Contains(msg.Content, []byte("harness-model-unknown")) {
				select {
				case f.modelInFlight <- struct{}{}:
				default:
				}
				select {
				case <-r.Context().Done():
				case <-f.releaseModel:
				}
				return nil, errors.New("lost in-flight model response")
			}
			if msg.Role == "system" &&
				bytes.Contains(msg.Content, []byte("use request_user_input before proposing the video")) {
				referencePolicy = true
			}
			if msg.Role == "user" && bytes.Contains(msg.Content, []byte("保存到当前验收画布")) {
				mode = "mixed-ask"
				if bytes.Contains(msg.Content, []byte("用生成的第二张图制作视频")) {
					mode = "mixed-explicit"
				}
			}
			if msg.Role == "system" && bytes.Contains(msg.Content, []byte("包装层级")) &&
				bytes.Contains(msg.Content, []byte("各层关键面")) {
				packagingCoverage = true
			}
			if msg.Role == "user" && bytes.Contains(msg.Content, []byte("测试香水瓶包装，自行决定")) {
				mode = "packaging-inferred"
			}
			if msg.Role == "user" && bytes.Contains(msg.Content, []byte("测试茶叶盒包装风格")) {
				mode = "packaging-question"
			}
			if msg.Role == "user" && bytes.Contains(msg.Content, []byte("先确认视频参考图")) {
				mode = "reference-question"
			}
			if msg.Role == "tool" {
				answered = answered || bytes.Contains(msg.Content, []byte("shot2"))
				toolReceipts++
			}
			modes := []string{"standalone-pass", "missing", "legacy", "stalled", "repaired", "uncertain"}
			for _, candidate := range modes {
				if msg.Role == "user" && bytes.Contains(msg.Content, []byte("harness-"+candidate)) {
					mode = candidate
				}
			}
		}
		var delta = map[string]any{"content": "两张图都已通过。"}
		finish := "stop"
		if reply, ok := imageCrewReply(body.Messages, body.Tools, toolReceipts); ok {
			delta = reply
			if reply["tool_calls"] != nil {
				finish = "tool_calls"
			}
		} else if mode == "packaging-question" {
			available := map[string]bool{}
			for _, tool := range body.Tools {
				available[tool.Function.Name] = true
			}
			for _, name := range []string{
				"save_creative_draft",
				"save_session_file",
				"execute_skill_script",
				"delegate_code",
			} {
				if available[name] {
					return nil, fmt.Errorf("packaging offered document tool %s", name)
				}
			}
			for _, name := range []string{
				"request_user_input",
				"read_skill_file",
				"ogc_create_media",
				"ogc_create_media_batch",
			} {
				if !available[name] {
					return nil, fmt.Errorf("packaging missing tool %s", name)
				}
			}
			switch toolReceipts {
			case 0:
				q := agent.Question{
					ID:          "packaging_direction",
					Title:       "这款岩茶的包装希望突出哪一点？",
					AllowCustom: true,
					Options: []agent.QuestionOption{
						{ID: "rock-strata", Label: "岩层切面 · 压纹抽屉盒"},
						{ID: "roast", Label: "焙火铜色 · 便携分装"},
					},
				}
				delta, finish = imageHarnessToolCall(
					0,
					"request_user_input",
					map[string]any{"questions": []agent.Question{q}},
				), "tool_calls"
			case 1:
				choice := ""
				for _, msg := range body.Messages {
					if msg.Role != "tool" {
						continue
					}
					if bytes.Contains(msg.Content, []byte("rock-strata")) {
						choice = "岩层切面"
					}
					if bytes.Contains(msg.Content, []byte("水彩")) {
						choice = "水彩"
					}
				}
				if choice == "" {
					return nil, errors.New("missing packaging choice on resume")
				}
				delta, finish = imageHarnessToolCall(
					1,
					"ogc_create_media",
					map[string]any{
						"kind":    "image",
						"modelId": f.selection.ID,
						"prompt":  "packaging-question-sample " + choice,
					},
				), "tool_calls"
			default:
				delta = map[string]any{"content": "已完成包装样张。"}
			}
		} else if mode == "packaging-inferred" {
			if !packagingCoverage {
				return nil, errors.New("packaging scope missing from active skill instructions")
			}
			switch toolReceipts {
			case 0:
				delta, finish = imageHarnessToolCall(
					0,
					"ogc_create_media",
					map[string]any{
						"kind":    "image",
						"modelId": f.selection.ID,
						"prompt":  "packaging-question-sample 雪松香水与外盒在专柜的主视觉",
					},
				), "tool_calls"
			case 1:
				items := []any{}
				for _, view := range []string{"瓶标正背及环绕接缝", "外盒各面排版", "内托限位与开启取用"} {
					items = append(
						items,
						map[string]any{
							"kind":    "image",
							"modelId": f.selection.ID,
							"prompt":  "packaging-question-sample " + view,
						},
					)
				}
				delta, finish = imageHarnessToolCall(
					1,
					"ogc_create_media_batch",
					map[string]any{"items": items},
				), "tool_calls"
			default:
				delta = map[string]any{"content": "已生成瓶标、外盒、装配取用和专柜主视觉。"}
			}
		} else if mode == "ip-suite" {
			delta, finish = f.ipReply(body.Messages, toolReceipts)
		} else if strings.HasPrefix(mode, "mixed-") {
			var err error
			delta, finish, err = f.mixedReply(mode, body.Messages, toolReceipts, referencePolicy)
			if err != nil {
				t.Logf("model fixture could not continue at tool receipt %d: %v", toolReceipts, err)
				return nil, err
			}
		} else if mode == "stalled" || mode == "repaired" || mode == "uncertain" {
			delta, finish = videoHarnessReply(mode, toolReceipts, f.video.ID)
		} else if mode == "reference-question" {
			if !referencePolicy {
				return nil, errors.New("canvas video reference policy missing from model request")
			}
			if toolReceipts == 0 {
				questions := []agent.Question{{ID: "source", Title: "视频用哪张参考图？", AllowCustom: true,
					Options: []agent.QuestionOption{{ID: "original", Label: "原图 A"}, {ID: "shot2", Label: "生成的第二张图"}}}}
				delta = imageHarnessToolCall(0, "request_user_input", map[string]any{"questions": questions})
				finish = "tool_calls"
			} else if answered {
				delta = map[string]any{"content": "视频将采用生成的第二张图。"}
			} else {
				return nil, errors.New("selected reference missing from resumed model request")
			}
		} else if mode == "canvas" && toolReceipts == 0 {
			delta, finish = imageHarnessToolCall(0, "ogc_read_canvas", map[string]any{}), "tool_calls"
		} else if mode == "legacy" && toolReceipts == 0 {
			args := map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": "harness-legacy-output"}
			delta, finish = imageHarnessToolCall(0, "ogc_create_media", args), "tool_calls"
		} else if (mode == "canvas" || mode == "standalone-pass") && toolReceipts < 2 {
			second := "harness-output-pass-2"
			if mode == "canvas" {
				second = "harness-output-wrong"
			}
			if mode == "standalone-pass" && toolReceipts == 0 {
				// An undersized proposal cannot reserve or charge an output.
				args := map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": "harness-output-single"}
				delta = imageHarnessToolCall(0, "ogc_create_media", args)
				finish = "tool_calls"
			} else {
				items := []any{
					map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": "harness-output-pass-1"},
					map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": second},
				}
				delta = imageHarnessToolCall(1, "ogc_create_media_batch", map[string]any{"items": items})
				finish = "tool_calls"
			}
		} else if mode == "standalone-pass" && toolReceipts == 2 {
			items := []any{
				map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": "harness-repeat-1"},
				map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": "harness-repeat-2"},
			}
			delta = imageHarnessToolCall(2, "ogc_create_media_batch", map[string]any{"items": items})
			finish = "tool_calls"
		}
		chunks := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n",
			mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta}}}),
			mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0,
				"delta": map[string]any{}, "finish_reason": finish}}}))
		return imageHarnessReply(strings.NewReader(chunks), "text/event-stream"), nil
	})}
}

func imageHarnessToolCall(index int, name string, args any) map[string]any {
	return map[string]any{"tool_calls": []any{map[string]any{
		"index": 0, "id": fmt.Sprintf("harness_image_%d", index), "type": "function",
		"function": map[string]any{"name": name, "arguments": mustJSON(args)},
	}}}
}

func imageHarnessReply(body io.Reader, kind string) *http.Response {
	return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{kind}},
		Body: io.NopCloser(body)}
}

func (f *imageAcceptanceHTTP) input(id, text string, requirement *agent.ImageRequirementInput) agent.Input {
	return agent.Input{RequestID: id, ModelID: f.model, ModelRevision: "chat-v1:1", Text: text,
		ImageRequirement: requirement,
		MediaOptions:     &agent.MediaOptions{PermissionMode: "automatic", Image: &f.selection}}
}

func (f *imageAcceptanceHTTP) request(t *testing.T, method, path string, body any, token string, want int) []byte {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(mustJSON(body)))
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
	req.Header.Set("Origin", f.origin)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-OpenGenCanvas-Request", "1")
	out := httptest.NewRecorder()
	f.handler.ServeHTTP(out, req)
	if out.Code != want {
		t.Fatalf("%s %s: %d want %d: %s", method, path, out.Code, want, out.Body.String())
	}
	return out.Body.Bytes()
}

func imageHarnessJSON[T any](t *testing.T, f *imageAcceptanceHTTP, method, path string, body any, want int) T {
	t.Helper()
	var value T
	imageHarnessMust(t, json.Unmarshal(f.request(t, method, path, body, f.token, want), &value))
	return value
}

func imageHarnessMust(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func (f *imageAcceptanceHTTP) media(t *testing.T, session, query string) []agent.MediaRequest {
	t.Helper()
	path := "/api/v1/agent/sessions/" + session + "/media" + query
	return imageHarnessJSON[struct{ Requests []agent.MediaRequest }](t, f, "GET", path, nil, 200).Requests
}

func (f *imageAcceptanceHTTP) waitRun(t *testing.T, path, expected string) agent.Detail {
	t.Helper()
	var detail agent.Detail
	for deadline := time.Now().Add(25 * time.Second); time.Now().Before(deadline); time.Sleep(60 * time.Millisecond) {
		detail = imageHarnessJSON[agent.Detail](t, f, "GET", path, nil, 200)
		if detail.Run.Status == expected {
			return detail
		}
		switch detail.Run.Status {
		case "completed", "succeeded", "blocked", "failed", "uncertain", "cancelled", "interrupted":
			t.Fatalf("expected %s, got %s (%s) steps=%s", expected, detail.Run.Status,
				detail.Run.ErrorCode, mustJSON(detail.Steps))
		}
	}
	t.Fatalf("timed out waiting for %s, got %s (%s)", expected, detail.Run.Status, detail.Run.ErrorCode)
	return detail
}

func exerciseImageAcceptanceCanvas(t *testing.T, f *imageAcceptanceHTTP, fixture imageAcceptanceFixture) string {
	t.Helper()
	const canvasID = "a6e00000-0000-4000-8100-000000000010"
	const pageID = "a6e00000-0000-4000-8100-000000000011"
	canvasPath, query := "/api/v1/canvases/"+canvasID, "?canvasId="+canvasID
	f.request(t, "PUT", canvasPath, map[string]string{"name": "图片成果验收"}, f.token, 201)
	lease := imageHarnessJSON[canvas.Lease](t, f, "POST", canvasPath+"/lease",
		canvas.LeaseInput{SessionID: pageID}, 200)
	access := canvas.Access{SessionID: pageID, Generation: lease.Generation}
	const referenceNodeID = "a6e00000-0000-4000-8100-000000000013"
	reference := f.uploadReference(t)
	seed := canvas.EmptyBatch("a6e00000-0000-4000-8100-000000000014", 0)
	seed.Access = access
	seed.Nodes.Create = append(seed.Nodes.Create, canvas.Node{ID: referenceNodeID, Type: "image", Name: "参考图",
		SchemaVersion: 1, Position: canvas.Point{}, Size: canvas.Size{Width: 320, Height: 320},
		Data: canvas.Data{AssetID: reference.ID}})
	f.request(t, "POST", canvasPath+"/batch", seed, f.token, 200)
	directive := fmt.Sprintf("图片：生成 %d 张，尺寸 %d×%d", fixture.Requirement.Count,
		fixture.Requirement.Width, fixture.Requirement.Height)
	input := f.input("a6e00000-0000-4000-8100-000000000001", directive, nil)
	input.MediaOptions.Context = &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: []string{referenceNodeID}}
	run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", input, 202)
	runPath := "/api/v1/agent/runs/" + run.ID + query
	f.request(t, "GET", runPath, nil, f.other, 404)
	operation := f.waitCanvasPreparation(t, run.SessionID, query)
	batch := operation.Batch
	batch.Access = access
	f.request(t, "POST", canvasPath+"/batch", batch, f.token, 200)
	f.request(t, "POST", "/api/v1/agent/canvas-operations/"+operation.ID+"/decision"+query,
		map[string]string{"status": "applied", "errorCode": ""}, f.token, 200)
	doc := imageHarnessJSON[canvas.Document](t, f, "GET", canvasPath, nil, 200)
	for _, node := range doc.Nodes {
		if node.ID != referenceNodeID && node.Position.Y+node.Size.Height/2 != seed.Nodes.Create[0].Size.Height/2 {
			t.Fatal("saved output row should be centered on the reference", node.Position)
		}
	}
	rows := f.media(t, run.SessionID, query)
	if len(rows) != 2 || f.posts.Load() != 0 {
		t.Fatalf("generation before saved canvas submission: %+v, POSTs=%d", rows, f.posts.Load())
	}
	decision := agent.MediaBatchDecision{Approve: true, Canvas: &agent.CanvasSubmission{
		CanvasRevision: doc.Canvas.Revision, SessionID: pageID, LeaseGeneration: lease.Generation}}
	for _, row := range rows {
		if len(row.InputAssetIDs) != 1 || row.InputAssetIDs[0] != reference.ID {
			t.Fatal("batch lost the selected reference image", row.InputAssetIDs)
		}
		decision.Requests = append(decision.Requests, agent.MediaBatchItem{ID: row.ID, Revision: row.Revision})
	}
	decisionPath := "/api/v1/agent/media/" + rows[0].ID + "/batch-decision" + query
	f.request(t, "POST", decisionPath, decision, f.token, 200)
	f.request(t, "POST", decisionPath, decision, f.token, 200)
	rows = f.waitImageArchive(t, run.SessionID, query)
	if detail := f.waitRun(t, runPath, "waiting_external"); detail.Run.FinishedAt != nil {
		t.Fatal("run finished before canvas save")
	}
	doc = imageHarnessJSON[canvas.Document](t, f, "GET", canvasPath, nil, 200)
	results := canvas.EmptyBatch("a6e00000-0000-4000-8100-000000000012", doc.Canvas.Revision)
	results.Access = access
	for _, row := range rows {
		for _, node := range doc.Nodes {
			if row.CanvasNodeID != nil && node.ID == *row.CanvasNodeID {
				data := node.Data
				data.AssetID = row.Generation.Result.ID
				results.Nodes.Update = append(results.Nodes.Update,
					canvas.NodeUpdate{ID: node.ID, Changes: canvas.NodeChanges{Data: &data}})
			}
		}
	}
	if len(results.Nodes.Update) != 2 {
		t.Fatal("expected both prepared target nodes")
	}
	stale := results
	stale.BaseRevision--
	f.request(t, "POST", canvasPath+"/batch", stale, f.token, 409)
	f.waitRun(t, runPath, "waiting_external")
	f.request(t, "POST", canvasPath+"/batch", results, f.token, 200)
	detail := f.waitRun(t, runPath, "blocked")
	if detail.Run.ErrorCode != "agent_image_acceptance_failed" || f.chatCalls.Load() != 2 || f.posts.Load() != 2 {
		t.Fatalf("wrong terminal outcome: %s (%s), %d model calls, %d generation POSTs", detail.Run.Status,
			detail.Run.ErrorCode, f.chatCalls.Load(), f.posts.Load())
	}
	requirement := detail.ImageRequirement
	if requirement == nil || requirement.Source != "directive" || requirement.Spec != fixture.Requirement ||
		requirement.SourceMessageID != detail.Messages[0].ID {
		t.Fatal("image requirement not attributed to the accepted user message", mustJSON(detail.ImageRequirement))
	}
	rows = f.media(t, run.SessionID, query)
	if f.referencePosts.Load() != int32(fixture.Requirement.Count) {
		t.Fatal("generation POSTs with the selected reference:", f.referencePosts.Load())
	}
	assertArchivedImageChecks(t, f, fixture, rows, detail)
	doc = imageHarnessJSON[canvas.Document](t, f, "GET", canvasPath, nil, 200)
	savedAssets := map[string]string{}
	for _, node := range doc.Nodes {
		savedAssets[node.ID] = node.Data.AssetID
	}
	for _, row := range rows {
		if row.CanvasNodeID == nil || savedAssets[*row.CanvasNodeID] != row.Generation.Result.ID {
			t.Fatal("archived asset was not bound to its target canvas node", row.ID)
		}
	}
	if len(doc.Nodes) != 3 || savedAssets[referenceNodeID] != reference.ID {
		t.Fatal("canvas did not preserve the reference and both generated assets", doc.Nodes)
	}
	replay := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", input, 202)
	if replay.ID != run.ID || replay.Status != "blocked" {
		t.Fatal("replaying the same task did not recover its blocked receipt")
	}
	changed := fixture.Requirement
	changed.Width++
	input.Text, input.ImageRequirement = "changed width", &changed
	f.request(t, "POST", "/api/v1/agent/runs", input, f.token, 409)
	if f.posts.Load() != 2 {
		t.Fatal("replaying a request dispatched more generation")
	}
	writeImageHarnessReport(t, fixture, rows, detail, f.posts.Load(), f.chatCalls.Load())
	return run.SessionID
}

func (f *imageAcceptanceHTTP) uploadReference(t *testing.T) generation.Asset {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	metadata := mustJSON(map[string]string{"requestId": "a6e00000-0000-4000-8100-000000000015"})
	imageHarnessMust(t, form.WriteField("input", metadata))
	file, err := form.CreateFormFile("file", "reference.png")
	imageHarnessMust(t, err)
	_, err = file.Write(f.referencePNG)
	imageHarnessMust(t, err)
	imageHarnessMust(t, form.Close())
	req := httptest.NewRequest("POST", "/api/v1/agent/images/upload", &body)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: f.token})
	req.Header.Set("Origin", f.origin)
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.Header.Set("X-OpenGenCanvas-Request", "1")
	res := httptest.NewRecorder()
	f.handler.ServeHTTP(res, req)
	if res.Code != 201 {
		t.Fatalf("reference upload failed: %d %s", res.Code, res.Body.String())
	}
	var asset generation.Asset
	imageHarnessMust(t, json.Unmarshal(res.Body.Bytes(), &asset))
	return asset
}

func (f *imageAcceptanceHTTP) waitCanvasPreparation(t *testing.T, session, query string) agent.CanvasOperation {
	t.Helper()
	path := "/api/v1/agent/sessions/" + session + "/canvas-operations" + query
	for deadline := time.Now().Add(12 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		out := imageHarnessJSON[struct{ Operations []agent.CanvasOperation }](t, f, "GET", path, nil, 200)
		if len(out.Operations) == 1 {
			return out.Operations[0]
		}
	}
	t.Fatal("media preparation did not reach the real canvas route")
	return agent.CanvasOperation{}
}

func (f *imageAcceptanceHTTP) waitImageArchive(t *testing.T, session, query string) []agent.MediaRequest {
	t.Helper()
	for deadline := time.Now().Add(25 * time.Second); time.Now().Before(deadline); time.Sleep(60 * time.Millisecond) {
		rows := f.media(t, session, query)
		ready := 0
		for _, row := range rows {
			if row.Generation != nil && row.Generation.Status == "succeeded" && row.Generation.Result != nil {
				ready++
			}
		}
		if ready == 2 {
			return rows
		}
	}
	t.Fatal("media archive did not complete")
	return nil
}

func assertArchivedImageChecks(t *testing.T, f *imageAcceptanceHTTP, fixture imageAcceptanceFixture,
	rows []agent.MediaRequest, detail agent.Detail) {
	t.Helper()
	if len(rows) != 2 {
		t.Fatal("expected original two media requests", mustJSON(rows))
	}
	for i, row := range rows {
		width, outcome := fixture.Requirement.Width, "passed"
		if i == 1 {
			width, outcome = fixture.MismatchedWidth, "failed"
		}
		check := row.ImageAcceptance
		if check == nil || check.Status != outcome || len(check.Outputs) != 1 ||
			check.ExpectedWidth != fixture.Requirement.Width || check.ExpectedHeight != fixture.Requirement.Height ||
			check.RequirementRevision != detail.ImageRequirement.Revision || check.Outputs[0].Status != outcome ||
			check.Outputs[0].AssetID != row.Generation.Result.ID || row.CanvasResultState != "saved" {
			t.Fatalf("wrong image %d receipt: %s", i+1, mustJSON(row))
		}
		if i == 1 && check.ErrorCode != "image_dimensions_mismatch" {
			t.Fatal("wrong image failure code", check.ErrorCode)
		}
		file := f.request(t, "GET", row.Generation.Result.URL, nil, f.token, 200)
		actual, err := png.DecodeConfig(bytes.NewReader(file))
		imageHarnessMust(t, err)
		if actual.Width != width || actual.Height != fixture.Requirement.Height ||
			check.Outputs[0].Width != actual.Width || check.Outputs[0].Height != actual.Height {
			t.Fatal("archived bytes did not match verification receipt", actual, check.Outputs[0])
		}
		f.request(t, "GET", row.Generation.Result.URL, nil, f.other, 404)
	}
	for _, step := range detail.Steps {
		if step.Name == "ogc_create_media_batch" {
			var receipt struct {
				IsError bool `json:"isError"`
				Details struct {
					Complete bool                 `json:"complete"`
					Requests []agent.MediaRequest `json:"requests"`
				} `json:"details"`
			}
			imageHarnessMust(t, json.Unmarshal(step.Result, &receipt))
			if !receipt.IsError || receipt.Details.Complete || len(receipt.Details.Requests) != 2 ||
				mustJSON(receipt.Details.Requests[1].ImageAcceptance) != mustJSON(rows[1].ImageAcceptance) {
				t.Fatal("wrong durable batch tool receipt", string(step.Result))
			}
			return
		}
	}
	t.Fatal("missing batch tool receipt")
}

func writeImageHarnessReport(t *testing.T, fixture imageAcceptanceFixture, rows []agent.MediaRequest,
	detail agent.Detail, posts, modelCalls int32) {
	t.Helper()
	t.Logf("%s: image 1 passed, image 2 failed (%dx%d), both saved, %d generation POSTs, Run blocked",
		fixture.ID, fixture.MismatchedWidth, fixture.Requirement.Height, posts)
	if path := os.Getenv("AGENT_HARNESS_REPORT"); path != "" {
		path = filepath.Join(filepath.Dir(path), "image-report.json")
		out := map[string]any{
			"case": fixture.ID, "provider": "simulated", "runId": detail.Run.ID, "status": detail.Run.Status,
			"errorCode": detail.Run.ErrorCode, "imageRequirement": detail.ImageRequirement,
			"modelRevision": detail.Run.ModelRevision, "executionMilliseconds": detail.Run.ExecutionMilliseconds,
			"generationPosts": posts, "modelCalls": modelCalls,
			"infrastructure": []string{"PostgreSQL", "River", "Pi", "HTTP", "local storage"},
		}
		items := make([]any, 0, len(rows))
		for _, row := range rows {
			items = append(items, map[string]any{
				"requestId": row.ID, "stepId": row.StepID, "generationTaskId": row.GenerationTaskID,
				"canvasNodeId": row.CanvasNodeID, "canvasResultState": row.CanvasResultState,
				"inputAssetIds":      row.InputAssetIDs,
				"imageModelRevision": row.ModelRevision, "acceptance": row.ImageAcceptance,
			})
		}
		out["items"] = items
		data, err := json.MarshalIndent(out, "", "  ")
		imageHarnessMust(t, err)
		imageHarnessMust(t, os.MkdirAll(filepath.Dir(path), 0755))
		imageHarnessMust(t, os.WriteFile(path, append(data, '\n'), 0600))
	}
}
