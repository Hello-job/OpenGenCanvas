package httpapitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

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
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestAudioGenerationIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err = database.Ready(ctx, db); err != nil {
		t.Fatal(err)
	}
	uid := func() string {
		var b [16]byte
		if _, e := rand.Read(b[:]); e != nil {
			t.Fatal(e)
		}
		b[6] = b[6]&15 | 64
		b[8] = b[8]&63 | 128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	hash, _ := auth.HashPassword("Audio generation fixture 123!")
	for _, id := range []string{"audio-generation-user", "audio-generation-other"} {
		if err = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	accounts := auth.New(db.ORM, "http://127.0.0.1:3134", nil)
	_, token, _ := accounts.Login(ctx, "audio-generation-user@example.test", "Audio generation fixture 123!")
	_, other, _ := accounts.Login(ctx, "audio-generation-other@example.test", "Audio generation fixture 123!")
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{21}, 32)))
	yes := true
	conn, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Audio generation fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "audio-fixture-key", Headers: &[]models.HeaderInput{{Name: "X-Fixture", Value: "private-fixture-header"}}, Enabled: &yes})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"apimart:gpt-4o-mini-tts", "apimart:suno-v6", "apimart:suno-sounds"} {
		pub, err := modelService.SaveModel(ctx, "", models.ModelInput{
			ConnectionID: conn.ID, TemplateID: id, Enabled: &yes,
		})
		mustProvider(t, err)
		publishScenarioModel(t, modelService, pub.ID)
	}
	catalog, err := modelService.Public(ctx)
	if err != nil || len(catalog) != 3 {
		t.Fatal("audio models missing", err)
	}
	// Complete, non-silent PCM16 WAV and a real MP3 fixture exercise both archive formats.
	wav := make([]byte, 44+24000*2*2)
	copy(wav, "RIFF")
	binary.LittleEndian.PutUint32(wav[4:], uint32(len(wav)-8))
	copy(wav[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(wav[16:], 16)
	binary.LittleEndian.PutUint16(wav[20:], 1)
	binary.LittleEndian.PutUint16(wav[22:], 1)
	binary.LittleEndian.PutUint32(wav[24:], 24000)
	binary.LittleEndian.PutUint32(wav[28:], 48000)
	binary.LittleEndian.PutUint16(wav[32:], 2)
	binary.LittleEndian.PutUint16(wav[34:], 16)
	copy(wav[36:], "data")
	binary.LittleEndian.PutUint32(wav[40:], uint32(len(wav)-44))
	for i := 44; i < len(wav); i += 2 {
		binary.LittleEndian.PutUint16(wav[i:], uint16((i%1000)*20))
	}
	mp3, err := os.ReadFile("../../storage/testdata/sample.mp3")
	if err != nil {
		t.Fatal(err)
	}
	var posts atomic.Int32
	var failSecond, ambiguous, unknown, failed atomic.Bool
	client := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		response := func(data []byte) *http.Response {
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data))}
		}
		if req.URL.Host == "audio.example.com" {
			if req.Header.Get("Authorization") != "" || req.Header.Get("X-Fixture") != "" || req.Header.Get("Cookie") != "" {
				t.Error("credentials leaked to download")
			}
			if req.URL.Path == "/second" && failSecond.Load() {
				return nil, errors.New("download fixture failure")
			}
			return response(mp3), nil
		}
		if req.Header.Get("Authorization") != "Bearer audio-fixture-key" || req.Header.Get("X-Fixture") != "private-fixture-header" {
			t.Error("snapshot authentication changed")
		}
		if req.Method == "POST" {
			posts.Add(1)
			if ambiguous.Load() {
				return nil, io.ErrUnexpectedEOF
			}
			var body map[string]any
			if json.NewDecoder(req.Body).Decode(&body) != nil {
				t.Error("invalid body")
			}
			switch req.URL.Path {
			case "/v1/audio/speech":
				if body["response_format"] != "wav" || body["voice"] == nil || body["speed"] == nil || body["input"] == nil || body["prompt"] != nil {
					t.Error("wrong speech protocol")
				}
				stream := bytes.Clone(wav)
				binary.LittleEndian.PutUint32(stream[4:8], ^uint32(0))
				binary.LittleEndian.PutUint32(stream[40:44], ^uint32(0))
				return response(stream), nil
			case "/v1/music/generations":
				if body["model"] != "suno" || body["custom"] != false || body["instrumental"] == nil {
					t.Error("wrong music protocol")
				}
			case "/v1/music/generations/sounds":
				if body["model"] != "suno" || body["type"] == nil || body["duration"] != nil {
					t.Error("wrong sound protocol")
				}
			default:
				t.Error("wrong POST route")
			}
			return response([]byte(`{"code":200,"data":[{"task_id":"audio_async"}]}`)), nil
		}
		if req.URL.Path == "/v1/music/tasks/audio_async" {
			if failed.Load() {
				return response([]byte(`{"code":200,"data":{"id":"audio_async","status":"failed","cost":0.04,` +
					`"usage":{"prompt_tokens":12}}}`)), nil
			}
			if unknown.Load() {
				return response([]byte(`{"code":200,"data":{"id":"audio_async","status":"unknown","progress":0}}`)), nil
			}
			return response([]byte(`{"code":200,"data":{"id":"audio_async","status":"completed","progress":100,"result":{"music":[{"status":"complete","title":"第一段","audio_url":"https://audio.example.com/first"},{"status":"complete","title":"第二段","audio_url":"https://audio.example.com/second"}]}}}`)), nil
		}
		return nil, errors.New("unexpected audio route")
	})}}
	store, _ := storage.NewLocal(t.TempDir())
	canvases := canvas.New(db.ORM)
	service := generation.New(db, modelService, client, store)
	service.Canvases = canvases
	queue, err := jobs.NewWithQueues(db, slog.New(slog.NewTextHandler(io.Discard, nil)),
		jobs.Registration{Queue: "images", Register: service.Register},
		jobs.Registration{Queue: "image-reconcile", Register: service.RegisterReconcile})

	if err != nil {
		t.Fatal(err)
	}
	service.Queue = queue
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, service)
	canvasapi.Register(router, accounts, canvases)
	agentapi.Register(router, accounts, &agent.Service{DB: db, Models: modelService})
	request := func(method, path string, body any, session string, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		if strings.Contains(out.Body.String(), "audio-fixture-key") || strings.Contains(out.Body.String(), "audio.example.com") || strings.Contains(out.Body.String(), "private-fixture-header") {
			t.Fatal("private runtime leaked")
		}
		return out
	}
	makeCanvas := func(mode string) (generation.Input, canvas.Access) {
		t.Helper()
		var model models.PublicModel
		for _, m := range catalog {
			if m.AudioMode == mode {
				model = m
			}
		}
		id, session, node := uid(), uid(), uid()
		if _, err = canvases.Create(ctx, "audio-generation-user", id, "音频生成验收"); err != nil {
			t.Fatal(err)
		}
		lease, err := canvases.Claim(ctx, "audio-generation-user", id, canvas.LeaseInput{SessionID: session})
		if err != nil {
			t.Fatal(err)
		}
		access := canvas.Access{SessionID: session, Generation: lease.Generation}
		params := map[string]any{}
		for _, f := range model.Fields {
			params[f.Key] = f.Default
		}
		n := canvas.Node{ID: node, Type: "audio", SchemaVersion: 1, Name: "音频", Position: canvas.Point{X: 400, Y: 220}, Size: canvas.Size{Width: 350, Height: 132}, Data: canvas.Data{Prompt: "声音测试", Audio: &canvas.AudioConfig{Mode: mode, Drafts: map[string]canvas.AudioDraft{}}, Generation: &canvas.Generation{ModelID: model.ID, TemplateRevision: model.Revision, Parameters: params, Drafts: map[string]map[string]any{}}}}
		saved, err := canvases.Save(ctx, "audio-generation-user", id, canvas.Batch{Access: access, RequestID: uid(), Nodes: canvas.NodeBatch{Create: []canvas.Node{n}}})
		if err != nil {
			t.Fatal(err)
		}
		return generation.Input{CanvasID: id, CanvasRevision: saved.Canvas.Revision, SessionID: session, LeaseGeneration: lease.Generation, RequestID: uid(), NodeID: node, ModelID: model.ID, TemplateRevision: model.Revision, Parameters: params, Prompt: "声音测试", InputAssetIDs: []string{}, AudioMode: mode}, access
	}
	wait := func(id, status string) generation.Task {
		t.Helper()
		deadline := time.Now().Add(30 * time.Second)
		for time.Now().Before(deadline) {
			task, e := service.Get(ctx, "audio-generation-user", id)
			if e != nil {
				t.Fatal(e)
			}
			if task.Status == status {
				return task
			}
			if task.Status == "failed" || task.Status == "uncertain" {
				t.Fatal("unexpected terminal", task.Status, task.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("task timeout", status)
		return generation.Task{}
	}
	in, access := makeCanvas("tts")
	request("POST", "/api/v1/audio-tasks", in, other, 404)
	bad := in
	bad.LeaseGeneration++
	request("POST", "/api/v1/audio-tasks", bad, token, 423)
	bad = in
	bad.AudioMode = "music"
	request("POST", "/api/v1/audio-tasks", bad, token, 409)
	// A queue failure rolls back the task, reservation and node binding.
	db.ORM.Exec(`CREATE FUNCTION audio_reject_job() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture queue rejection'; END $$ LANGUAGE plpgsql`)
	db.ORM.Exec(`CREATE TRIGGER audio_reject_job BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION audio_reject_job()`)
	request("POST", "/api/v1/audio-tasks", in, token, 500)
	db.ORM.Exec("DROP TRIGGER audio_reject_job ON river_job")
	db.ORM.Exec("DROP FUNCTION audio_reject_job()")
	var count int64
	db.ORM.Model(&generation.Task{}).Where("user_id=?", "audio-generation-user").Count(&count)
	if count != 0 {
		t.Fatal("partial task accepted")
	}
	doc, _ := canvases.Get(ctx, "audio-generation-user", in.CanvasID)
	if doc.Nodes[0].TaskID != "" {
		t.Fatal("partial binding")
	}
	created := request("POST", "/api/v1/audio-tasks", in, token, 201)
	var speech generation.Task
	_ = json.Unmarshal(created.Body.Bytes(), &speech)
	var jobsCount int64
	db.ORM.Table("river_job").Where("args->>'taskId'=?", speech.ID).Count(&jobsCount)
	if jobsCount != 1 {
		t.Fatal("missing transactional job")
	}
	retry := request("POST", "/api/v1/audio-tasks", in, token, 201)
	var same generation.Task
	_ = json.Unmarshal(retry.Body.Bytes(), &same)
	if same.ID != speech.ID {
		t.Fatal("duplicate accepted")
	}
	bad = in
	bad.Prompt = "changed"
	request("POST", "/api/v1/audio-tasks", bad, token, 409)
	no := false
	changed, err := modelService.SaveConnection(ctx, conn.ID, models.ConnectionInput{Name: conn.Name, Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "rotated-fixture-key", Enabled: &no, Version: conn.Version})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Exec(`CREATE FUNCTION audio_reject_checkpoint() RETURNS trigger AS $$ BEGIN IF NEW.kind='audio' AND NEW.audio_mode='tts' AND NEW.status='saving' THEN RAISE EXCEPTION 'fixture checkpoint failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`).Error; err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Exec(`CREATE TRIGGER audio_reject_checkpoint BEFORE UPDATE ON image_tasks FOR EACH ROW EXECUTE FUNCTION audio_reject_checkpoint()`).Error; err != nil {
		t.Fatal(err)
	}
	if err = queue.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer queue.StopAndCancel(context.Background())
	checkpointFailed := false
	checkpointDeadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(checkpointDeadline) {
		var retrying int64
		db.ORM.Table("river_job").Where("args->>'taskId'=? AND state='retryable'", speech.ID).Count(&retrying)
		if retrying == 1 {
			checkpointFailed = true
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !checkpointFailed {
		t.Fatal("checkpoint failure not exercised")
	}
	if data, e := store.ReadObject(ctx, nil, speech.ID); e != nil || !bytes.Equal(data, wav) {
		t.Fatal("speech was not staged before checkpoint", e)
	}
	db.ORM.Exec("DROP TRIGGER audio_reject_checkpoint ON image_tasks")
	db.ORM.Exec("DROP FUNCTION audio_reject_checkpoint()")
	speech = wait(speech.ID, "succeeded")
	if speech.Result == nil || speech.Result.ContentType != "audio/wav" || len(speech.AudioOutputs) != 1 {
		t.Fatal("speech archive")
	}
	if posts.Load() != 1 {
		t.Fatal("speech archive recovery resubmitted POST")
	}
	if _, err = modelService.SaveConnection(ctx, conn.ID, models.ConnectionInput{Name: conn.Name, Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "audio-fixture-key", Enabled: &yes, Version: changed.Version}); err != nil {
		t.Fatal(err)
	}
	doc, _ = canvases.Get(ctx, "audio-generation-user", in.CanvasID)
	if doc.Nodes[0].Data.AssetID != "" || doc.Nodes[0].TaskID != speech.ID {
		t.Fatal("worker changed node data")
	}
	request("GET", "/api/v1/audio-tasks/"+speech.ID, nil, other, 404)
	request("GET", "/api/v1/image-tasks/"+speech.ID, nil, token, 404)
	for _, mode := range []string{"music", "soundEffect"} {
		input, a := makeCanvas(mode)
		before := posts.Load()
		if mode == "music" {
			failSecond.Store(true)
		}
		out := request("POST", "/api/v1/audio-tasks", input, token, 201)
		var task generation.Task
		_ = json.Unmarshal(out.Body.Bytes(), &task)
		if mode == "music" {
			wait(task.ID, "saving")
			time.Sleep(250 * time.Millisecond)
			partial, _ := service.Get(ctx, "audio-generation-user", task.ID)
			if partial.Result != nil || len(partial.AudioOutputs) > 0 {
				t.Fatal("partial output exposed")
			}
			failSecond.Store(false)
		}
		task = wait(task.ID, "succeeded")
		if posts.Load() != before+1 || len(task.AudioOutputs) != 2 || task.AudioOutputs[1].Index != 1 || task.Result.ID != task.AudioOutputs[0].Asset.ID {
			t.Fatal("outputs or duplicate POST")
		}
		selected := task.AudioOutputs[1].Asset
		d, _ := canvases.Get(ctx, "audio-generation-user", input.CanvasID)
		data := d.Nodes[0].Data
		data.AssetID = selected.ID
		data.OutputSelection = &canvas.OutputSelection{TaskID: task.ID, AssetID: selected.ID}
		if _, err = canvases.Save(ctx, "audio-generation-user", input.CanvasID, canvas.Batch{Access: a, RequestID: uid(), BaseRevision: d.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: input.NodeID, Changes: canvas.NodeChanges{Data: &data}}}}}); err != nil {
			t.Fatal("audio selection", err)
		}
		restored, _ := canvases.Get(ctx, "audio-generation-user", input.CanvasID)
		if restored.Nodes[0].Result.ID != selected.ID {
			t.Fatal("selected audio lost")
		}
	}
	// Unknown async tasks retain their ID and never submit a second billable request.
	input, _ := makeCanvas("music")
	unknown.Store(true)
	before := posts.Load()
	out := request("POST", "/api/v1/audio-tasks", input, token, 201)
	var pending generation.Task
	_ = json.Unmarshal(out.Body.Bytes(), &pending)
	wait(pending.ID, "processing")
	time.Sleep(3200 * time.Millisecond)
	p, _ := service.Get(ctx, "audio-generation-user", pending.ID)
	if p.Status != "processing" || posts.Load() != before+1 {
		t.Fatal("unknown task resubmitted")
	}
	unknown.Store(false)
	wait(p.ID, "succeeded")
	failed.Store(true)
	input, _ = makeCanvas("music")
	var rejected generation.Task
	out = request("POST", "/api/v1/audio-tasks", input, token, 201)
	if err := json.Unmarshal(out.Body.Bytes(), &rejected); err != nil {
		t.Fatal(err)
	}
	rejected = wait(rejected.ID, "failed")
	if rejected.Billing == nil || rejected.Billing.State != "uncertain" || rejected.Billing.UpstreamState != "failed" {
		t.Fatal("accepted audio failure lost the hold or provider outcome", rejected.Billing)
	}
	failed.Store(false)
	if !rejected.CanRecover {
		t.Fatal("accepted audio failure has no recovery action")
	}
	recoveryPath := "/api/v1/media-tasks/" + rejected.ID + "/recover"
	request("POST", recoveryPath, nil, other, 404)
	before = posts.Load()
	request("POST", recoveryPath, nil, token, 202)
	request("POST", recoveryPath, nil, token, 202)
	var restored generation.Task
	for until := time.Now().Add(30 * time.Second); time.Now().Before(until); {
		restored, err = service.Get(ctx, "audio-generation-user", rejected.ID)
		if err != nil {
			t.Fatal(err)
		}
		if restored.Status == "succeeded" || restored.MediaAction == nil ||
			restored.MediaAction.Status == "failed" || restored.MediaAction.Status == "uncertain" {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if posts.Load() != before || len(restored.AudioOutputs) == 0 || restored.Billing == nil ||
		restored.Billing.State != "settled" {
		t.Fatalf("audio recovery resubmitted or did not settle: %+v %+v", restored.Billing, restored.MediaAction)
	}

	// An ambiguous billing POST is terminal uncertain, not retryable by a worker.
	input, _ = makeCanvas("tts")
	ambiguous.Store(true)
	out = request("POST", "/api/v1/audio-tasks", input, token, 201)
	var uncertain generation.Task
	_ = json.Unmarshal(out.Body.Bytes(), &uncertain)
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		uncertain, _ = service.Get(ctx, "audio-generation-user", uncertain.ID)
		if uncertain.Status == "uncertain" {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if uncertain.Status != "uncertain" {
		t.Fatal("ambiguous POST not retained")
	}
	before = posts.Load()
	time.Sleep(500 * time.Millisecond)
	if posts.Load() != before {
		t.Fatal("ambiguous POST resent")
	}
	ambiguous.Store(false)
	// Existing lease and ownership checks still guard any subsequent audio save.
	if _, err = canvases.Claim(ctx, "audio-generation-user", in.CanvasID, canvas.LeaseInput{SessionID: uid(), Takeover: true}); err != nil {
		t.Fatal(err)
	}
	request("POST", "/api/v1/audio-tasks", in, token, 201)
	_ = access
	if addr := os.Getenv("AUDIO_GENERATION_UI"); addr != "" {
		if addr != "127.0.0.1:18195" {
			t.Fatal("loopback fixture only")
		}
		input, a := makeCanvas("tts")
		if err = canvases.Release(ctx, "audio-generation-user", input.CanvasID, a); err != nil {
			t.Fatal(err)
		}
		listener, err := net.Listen("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("AUDIO_GENERATION_UI_READY", input.CanvasID)
		deadline := time.Now().Add(20 * time.Minute)
		for time.Now().Before(deadline) {
			if _, e := os.Stat(os.Getenv("AUDIO_GENERATION_UI_STOP")); e == nil {
				break
			}
			time.Sleep(time.Second)
		}
	}
}
