package httpapitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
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

func voiceWAV(seconds int) []byte {
	data := make([]byte, 44+24000*2*seconds)
	copy(data, "RIFF")
	binary.LittleEndian.PutUint32(data[4:], uint32(len(data)-8))
	copy(data[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(data[16:], 16)
	binary.LittleEndian.PutUint16(data[20:], 1)
	binary.LittleEndian.PutUint16(data[22:], 1)
	binary.LittleEndian.PutUint32(data[24:], 24000)
	binary.LittleEndian.PutUint32(data[28:], 48000)
	binary.LittleEndian.PutUint16(data[32:], 2)
	binary.LittleEndian.PutUint16(data[34:], 16)
	copy(data[36:], "data")
	binary.LittleEndian.PutUint32(data[40:], uint32(len(data)-44))
	for i := 44; i < len(data); i += 2 {
		binary.LittleEndian.PutUint16(data[i:], uint16(i%3000))
	}
	return data
}

func TestVoiceLibraryIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 5 * time.Minute
	if os.Getenv("VOICE_LIBRARY_UI") != "" {
		timeout = 20 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	if e = database.Ready(ctx, db); e != nil {
		t.Fatal(e)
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
	hash, _ := auth.HashPassword("Voice library fixture 123!")
	for _, id := range []string{"voice-library-user", "voice-library-other"} {
		if e = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", PasswordHash: hash, Role: "user"}).Error; e != nil {
			t.Fatal(e)
		}
	}
	accounts := auth.New(db.ORM, "http://127.0.0.1:3134", nil)
	_, token, e := accounts.Login(ctx, "voice-library-user@example.test", "Voice library fixture 123!")
	if e != nil {
		t.Fatal(e)
	}
	_, other, e := accounts.Login(ctx, "voice-library-other@example.test", "Voice library fixture 123!")
	if e != nil {
		t.Fatal(e)
	}
	ms, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{39}, 32)))
	if e != nil {
		t.Fatal(e)
	}
	yes, no := true, false
	conn, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Voice library fixture", Provider: "minimax", APIKey: "voice-fixture-secret", Headers: &[]models.HeaderInput{{Name: "X-Fixture", Value: "voice-private-header"}}, Enabled: &yes})
	if e != nil {
		t.Fatal(e)
	}
	pub, e := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: "minimax:speech-2.8-hd", Enabled: &yes})
	if e != nil {
		t.Fatal(e)
	}
	publishScenarioModel(t, ms, pub.ID)
	var clonePosts, speechPosts, uploads, reads atomic.Int32
	var ambiguous atomic.Bool
	client := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host == "api.apimart.ai" {
			if req.Header.Get("Authorization") != "Bearer fixed-voice-secret" || req.URL.Path != "/v1/audio/speech" {
				t.Error("wrong fixed speech route")
			}
			speechPosts.Add(1)
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(voiceWAV(2)))}, nil
		}
		response := func(value any) *http.Response {
			data, _ := json.Marshal(value)
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data))}
		}
		if req.URL.Host != "api.minimax.io" || req.Header.Get("Authorization") != "Bearer voice-fixture-secret" || req.Header.Get("X-Fixture") != "voice-private-header" {
			t.Error("wrong frozen voice connection")
		}
		if req.URL.Path == "/v1/files/upload" {
			uploads.Add(1)
			if e := req.ParseMultipartForm(21 * 1024 * 1024); e != nil {
				t.Error(e)
			}
			defer req.MultipartForm.RemoveAll()
			if req.FormValue("purpose") != "voice_clone" {
				t.Error("wrong upload purpose")
			}
			return response(map[string]any{"file": map[string]any{"file_id": int64(123456789012345678)}, "base_resp": map[string]any{"status_code": 0}}), nil
		}
		var body map[string]any
		if json.NewDecoder(req.Body).Decode(&body) != nil {
			t.Error("invalid voice body")
		}
		switch req.URL.Path {
		case "/v1/get_voice":
			reads.Add(1)
			if body["voice_type"] != "system" {
				t.Error("private provider voice discovery is forbidden")
			}
			return response(map[string]any{"system_voice": []map[string]any{{"voice_id": "Chinese (Mandarin)_Reliable_Executive", "voice_name": "沉稳男声"}, {"voice_id": "Chinese (Mandarin)_News_Anchor", "voice_name": "新闻女声"}}, "base_resp": map[string]any{"status_code": 0}}), nil
		case "/v1/voice_clone":
			clonePosts.Add(1)
			if ambiguous.Load() {
				return nil, io.ErrUnexpectedEOF
			}
			if body["text"] != nil || body["model"] != nil || body["file_id"] != float64(123456789012345678) || !strings.HasPrefix(fmt.Sprint(body["voice_id"]), "omv") {
				t.Error("wrong clone request or implicit paid preview")
			}
			return response(map[string]any{"base_resp": map[string]any{"status_code": 0}}), nil
		case "/v1/t2a_v2":
			speechPosts.Add(1)
			settings, _ := body["voice_setting"].(map[string]any)
			audio, _ := body["audio_setting"].(map[string]any)
			if settings["voice_id"] == nil || settings["speed"] != float64(1) || audio["format"] != "wav" || body["stream"] != false || body["output_format"] != "hex" {
				t.Error("wrong speech snapshot")
			}
			return response(map[string]any{"data": map[string]any{"audio": hex.EncodeToString(voiceWAV(2)), "status": 2}, "base_resp": map[string]any{"status_code": 0}}), nil
		}
		return nil, errors.New("unexpected voice route")
	})}}
	store, _ := storage.NewLocal(t.TempDir())
	canvases := canvas.New(db.ORM)
	s := generation.New(db, ms, client, store)
	s.Canvases = canvases
	queue, e := jobs.New(db, slog.New(slog.NewTextHandler(io.Discard, nil)), s.Register)
	if e != nil {
		t.Fatal(e)
	}
	s.Queue = queue
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	registerModelRoutes(router, accounts, ms)
	mediaapi.Register(router, accounts, s)
	canvasapi.Register(router, accounts, canvases)
	agentapi.Register(router, accounts, &agent.Service{DB: db, Models: ms})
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
		for _, secret := range []string{"voice-fixture-secret", "voice-private-header", "upstream_file_id", "provider_key", "omv"} {
			if strings.Contains(out.Body.String(), secret) {
				t.Fatal("private voice runtime leaked", secret)
			}
		}
		return out
	}
	list := func(session string) []generation.Voice {
		t.Helper()
		out := request("GET", "/api/v1/audio-voices?modelId="+pub.ID, nil, session, 200)
		var r struct{ Voices []generation.Voice }
		if e = json.Unmarshal(out.Body.Bytes(), &r); e != nil {
			t.Fatal(e)
		}
		return r.Voices
	}
	if voices := list(token); len(voices) != 2 || (!voices[0].Default && !voices[1].Default) {
		t.Fatal("system library/default missing", voices)
	}
	if clonePosts.Load() != 0 || speechPosts.Load() != 0 {
		t.Fatal("library made paid request")
	}
	request("GET", "/api/v1/audio-voices?modelId="+pub.ID, nil, "", 401)
	upload := func(id, source string, data []byte, session string, want int) generation.VoiceSampleResult {
		t.Helper()
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		in, _ := json.Marshal(map[string]any{"requestId": id, "source": source})
		_ = form.WriteField("input", string(in))
		f, _ := form.CreateFormFile("file", "wrong-extension.mp3")
		_, _ = f.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", "/api/v1/audio-voice-samples", &buf)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("upload got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var r generation.VoiceSampleResult
		_ = json.Unmarshal(out.Body.Bytes(), &r)
		return r
	}
	sampleID := uid()
	sample := upload(sampleID, "uploaded", voiceWAV(12), token, 201)
	if sample.DurationMS != 12000 || sample.Asset.ContentType != "audio/wav" {
		t.Fatal("invalid sample inspection")
	}
	again := upload(sampleID, "uploaded", voiceWAV(12), token, 201)
	if sample.Asset.ID != again.Asset.ID {
		t.Fatal("sample duplicated")
	}
	upload(sampleID, "recorded", voiceWAV(12), token, 409)
	upload(uid(), "uploaded", voiceWAV(2), token, 400)
	upload(uid(), "uploaded", []byte("not audio"), token, 400)
	request("GET", sample.Asset.URL, nil, other, 404)
	catalog, _ := ms.Public(ctx)
	model := catalog[0]
	input := generation.VoiceCloneInput{RequestID: uid(), ModelID: pub.ID, TemplateRevision: model.Revision, SampleAssetID: sample.Asset.ID, Name: "我的声音", Consent: true}
	request("POST", "/api/v1/audio-voice-clones", input, other, 404)
	bad := input
	bad.Consent = false
	request("POST", "/api/v1/audio-voice-clones", bad, token, 400)
	// A rejected queue insert must roll back the owned voice and the request receipt.
	for _, sql := range []string{`CREATE FUNCTION voice_reject_job() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture queue rejection'; END $$ LANGUAGE plpgsql`, `CREATE TRIGGER voice_reject_job BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION voice_reject_job()`} {
		if e = db.ORM.Exec(sql).Error; e != nil {
			t.Fatal(e)
		}
	}
	request("POST", "/api/v1/audio-voice-clones", input, token, 500)
	if e = db.ORM.Exec("DROP TRIGGER voice_reject_job ON river_job").Error; e != nil {
		t.Fatal(e)
	}
	_ = db.ORM.Exec("DROP FUNCTION voice_reject_job()").Error
	var n int64
	db.ORM.Model(&generation.Voice{}).Where("user_id=?", "voice-library-user").Count(&n)
	if n != 0 {
		t.Fatal("voice survived rejected transaction")
	}
	out := request("POST", "/api/v1/audio-voice-clones", input, token, 201)
	var voice generation.Voice
	_ = json.Unmarshal(out.Body.Bytes(), &voice)
	againOut := request("POST", "/api/v1/audio-voice-clones", input, token, 201)
	if !bytes.Contains(againOut.Body.Bytes(), []byte(voice.ID)) {
		t.Fatal("clone retry duplicated")
	}
	bad = input
	bad.Name = "另一个名字"
	request("POST", "/api/v1/audio-voice-clones", bad, token, 409)
	var stored generation.Voice
	db.ORM.Take(&stored, "id=?", voice.ID)
	if bytes.Contains(stored.EncryptedRuntime, []byte("voice-fixture-secret")) {
		t.Fatal("plaintext clone secret")
	}
	db.ORM.Table("river_job").Where("args->>'voiceId'=?", voice.ID).Count(&n)
	if n != 1 {
		t.Fatal("clone queue missing or duplicated")
	}
	changed, e := ms.SaveConnection(ctx, conn.ID, models.ConnectionInput{Name: conn.Name, Provider: "minimax", APIKey: "rotated-secret", Enabled: &no, Version: conn.Version})
	if e != nil {
		t.Fatal(e)
	}
	if e = queue.Start(context.Background()); e != nil {
		t.Fatal(e)
	}
	defer queue.StopAndCancel(context.Background())
	waitVoice := func(id, status string) generation.Voice {
		t.Helper()
		deadline := time.Now().Add(35 * time.Second)
		for time.Now().Before(deadline) {
			var v generation.Voice
			if e = db.ORM.Take(&v, "id=?", id).Error; e != nil {
				t.Fatal(e)
			}
			if v.Status == status {
				return v
			}
			if v.Status == "failed" || v.Status == "uncertain" {
				t.Fatalf("unexpected clone terminal %s %s", v.Status, v.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("voice did not complete")
		return generation.Voice{}
	}
	waitVoice(voice.ID, "ready")
	var cloneCharge credits.ExecutionCharge
	if e := db.ORM.First(&cloneCharge, "business_id=?", "voice:"+voice.ID).Error; e != nil ||
		cloneCharge.Mode != "shadow" || cloneCharge.State != "settled" ||
		cloneCharge.PricingStatus != "quoted" || cloneCharge.Amount == nil || *cloneCharge.Amount != 2000 {
		t.Fatal("clone billing receipt", cloneCharge, e)
	}

	if clonePosts.Load() != 1 || uploads.Load() != 1 || speechPosts.Load() != 0 {
		t.Fatal("clone did not honor frozen connection or implicit billing")
	}
	conn, e = ms.SaveConnection(ctx, conn.ID, models.ConnectionInput{Name: conn.Name, Provider: "minimax", APIKey: "voice-fixture-secret", Enabled: &yes, Version: changed.Version})
	if e != nil {
		t.Fatal(e)
	}
	request("PUT", "/api/v1/audio-voices/"+voice.ID+"/favorite", map[string]any{"favorite": true}, other, 404)
	request("PATCH", "/api/v1/audio-voices/"+voice.ID, map[string]any{"name": "hack", "version": 1}, other, 404)
	if len(list(other)) != 2 {
		t.Fatal("other account saw private voice")
	}
	request("PUT", "/api/v1/audio-voices/"+voice.ID+"/favorite", map[string]any{"favorite": true}, token, 204)
	request("PATCH", "/api/v1/audio-voices/"+voice.ID, map[string]any{"name": "我的新声音", "version": 1}, token, 204)
	request("PATCH", "/api/v1/audio-voices/"+voice.ID, map[string]any{"name": "旧修改", "version": 1}, token, 409)
	found := false
	for _, v := range list(token) {
		if v.ID == voice.ID {
			found = v.Favorite && v.Version == 2 && v.Name == "我的新声音"
		}
	}
	if !found || speechPosts.Load() != 0 {
		t.Fatal("favorite/rename failed or generated audio")
	}
	preview := generation.VoicePreviewInput{RequestID: uid(), ModelID: pub.ID, TemplateRevision: model.Revision, VoiceID: voice.ID}
	request("POST", "/api/v1/audio-voice-previews", preview, other, 404)
	out = request("POST", "/api/v1/audio-voice-previews", preview, token, 201)
	var task generation.Task
	_ = json.Unmarshal(out.Body.Bytes(), &task)
	request("POST", "/api/v1/audio-voice-previews", preview, token, 201)
	waitTask := func(id string) generation.Task {
		t.Helper()
		deadline := time.Now().Add(35 * time.Second)
		for time.Now().Before(deadline) {
			task, e := s.Get(ctx, "voice-library-user", id)
			if e != nil {
				t.Fatal(e)
			}
			if task.Status == "succeeded" {
				return task
			}
			if task.Status == "failed" || task.Status == "uncertain" {
				t.Fatal("unexpected audio terminal", task.Status, task.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("speech did not archive")
		return generation.Task{}
	}
	task = waitTask(task.ID)
	if !task.VoicePreview || task.Result == nil || task.VoiceID == nil || *task.VoiceID != voice.ID {
		t.Fatal("preview not archived")
	}
	request("GET", task.Result.URL, nil, other, 404)
	if speechPosts.Load() != 1 {
		t.Fatal("preview retry billed twice")
	}
	for _, v := range list(token) {
		if v.ID == voice.ID && (v.Preview == nil || v.Preview.Result == nil || v.FirstUsedAt == nil) {
			t.Fatal("preview reuse/activation missing")
		}
	}
	// Save the selection and use the same single audio node for synthesis.
	canvasID, nodeID, sessionID := uid(), uid(), uid()
	_, e = canvases.Create(ctx, "voice-library-user", canvasID, "音色库验收")
	if e != nil {
		t.Fatal(e)
	}
	lease, e := canvases.Claim(ctx, "voice-library-user", canvasID, canvas.LeaseInput{SessionID: sessionID})
	if e != nil {
		t.Fatal(e)
	}
	access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
	node := canvas.Node{ID: nodeID, Type: "audio", Name: "音频", SchemaVersion: 1, Position: canvas.Point{X: 400, Y: 220}, Size: canvas.Size{Width: 350, Height: 132}, Data: canvas.Data{Prompt: "你好，我是克隆音色。", Audio: &canvas.AudioConfig{Mode: "tts", VoiceID: voice.ID, Drafts: map[string]canvas.AudioDraft{}}, Generation: &canvas.Generation{ModelID: pub.ID, TemplateRevision: model.Revision, Parameters: map[string]any{"speed": float64(1)}, Drafts: map[string]map[string]any{}}}}
	saved, e := canvases.Save(ctx, "voice-library-user", canvasID, canvas.Batch{RequestID: uid(), Access: access, Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}})
	if e != nil {
		t.Fatal(e)
	}
	gen := generation.Input{RequestID: uid(), CanvasID: canvasID, CanvasRevision: saved.Canvas.Revision, SessionID: sessionID, LeaseGeneration: lease.Generation, NodeID: nodeID, AudioMode: "tts", VoiceID: voice.ID, ModelID: pub.ID, TemplateRevision: model.Revision, Parameters: map[string]any{"speed": float64(1)}, Prompt: node.Data.Prompt, InputAssetIDs: []string{}}
	wrong := gen
	wrong.VoiceID = ""
	request("POST", "/api/v1/audio-tasks", wrong, token, 409)
	out = request("POST", "/api/v1/audio-tasks", gen, token, 201)
	var generated generation.Task
	_ = json.Unmarshal(out.Body.Bytes(), &generated)
	request("DELETE", "/api/v1/audio-voices/"+voice.ID, map[string]any{"version": 2}, token, 204)
	generated = waitTask(generated.ID)
	if generated.Result == nil || speechPosts.Load() != 2 {
		t.Fatal("removed voice broke accepted snapshot")
	}
	request("GET", generated.Result.URL, nil, token, 200)
	gen.RequestID = uid()
	request("POST", "/api/v1/audio-tasks", gen, token, 404)
	node.Data.Prompt = "新的输入"
	if _, e = canvases.Save(ctx, "voice-library-user", canvasID, canvas.Batch{RequestID: uid(), Access: access, BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}}); e != nil {
		t.Fatal("removed voice prevented saving input", e)
	}
	// Foreign private IDs cannot be introduced via active OR inactive mode drafts.
	foreignID, foreignSession := uid(), uid()
	_, _ = canvases.Create(ctx, "voice-library-other", foreignID, "另一个账户")
	foreignLease, e := canvases.Claim(ctx, "voice-library-other", foreignID, canvas.LeaseInput{SessionID: foreignSession})
	if e != nil {
		t.Fatal(e)
	}
	node.ID = uid()
	if _, e = canvases.Save(ctx, "voice-library-other", foreignID, canvas.Batch{RequestID: uid(), Access: canvas.Access{SessionID: foreignSession, Generation: foreignLease.Generation}, Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}); !errors.Is(e, canvas.ErrInvalid) {
		t.Fatal("foreign voice was saved", e)
	}
	ambiguous.Store(true)
	input.RequestID = uid()
	input.Name = "响应丢失"
	out = request("POST", "/api/v1/audio-voice-clones", input, token, 201)
	var unknown generation.Voice
	_ = json.Unmarshal(out.Body.Bytes(), &unknown)
	waitVoice(unknown.ID, "uncertain")
	var unknownCharge credits.ExecutionCharge
	if e := db.ORM.First(&unknownCharge, "business_id=?", "voice:"+unknown.ID).Error; e != nil || unknownCharge.State != "uncertain" {
		t.Fatal("lost clone response released", unknownCharge, e)
	}

	before := clonePosts.Load()
	worker := generation.VoiceWorker{Service: s}
	if e = worker.Work(ctx, &river.Job[generation.VoiceArgs]{Args: generation.VoiceArgs{VoiceID: unknown.ID}}); e != nil {
		t.Fatal(e)
	}
	request("POST", "/api/v1/audio-voice-clones", input, token, 201)
	if clonePosts.Load() != before {
		t.Fatal("uncertain clone resubmitted")
	}
	ambiguous.Store(false)
	// The private catalogue cap is enforced under the account lock before any new job.
	var activeCount int64
	db.ORM.Model(&generation.Voice{}).Where("user_id=? AND deleted_at IS NULL", "voice-library-user").Count(&activeCount)
	var fillers []generation.Voice
	var fillerIDs []string
	for i := activeCount; i < 50; i++ {
		v := stored
		v.ID = uid()
		requestID := uid()
		v.RequestID = &requestID
		v.ProviderKey = "omv" + strings.ReplaceAll(v.ID, "-", "")
		v.Status = "ready"
		v.Name = "quota fixture"
		v.DeletedAt = nil
		fillers = append(fillers, v)
		fillerIDs = append(fillerIDs, v.ID)
	}
	if e = db.ORM.Create(&fillers).Error; e != nil {
		t.Fatal(e)
	}
	input.RequestID = uid()
	out = request("POST", "/api/v1/audio-voice-clones", input, token, 429)
	if !strings.Contains(out.Body.String(), "audio_voice_limit") {
		t.Fatal("voice cap has no actionable error")
	}
	if e = db.ORM.Where("id IN ?", fillerIDs).Delete(&generation.Voice{}).Error; e != nil {
		t.Fatal(e)
	}
	// GPT voices remain fixed and cannot consume MiniMax private keys.
	fixedConn, e := ms.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Fixed voice fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
		APIKey: "fixed-voice-secret", Enabled: &yes,
	})
	if e != nil {
		t.Fatal(e)
	}
	fixedModel, e := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: fixedConn.ID, TemplateID: "apimart:gpt-4o-mini-tts", Enabled: &yes})
	if e != nil {
		t.Fatal(e)
	}
	publishScenarioModel(t, ms, fixedModel.ID)
	fixedOut := request("GET", "/api/v1/audio-voices?modelId="+fixedModel.ID, nil, token, 200)
	var fixed struct{ Voices []generation.Voice }
	_ = json.Unmarshal(fixedOut.Body.Bytes(), &fixed)
	if len(fixed.Voices) != 6 || fixed.Voices[0].ParameterValue == "" {
		t.Fatal("fixed speech library missing")
	}
	all, _ := ms.Public(ctx)
	var fixedRevision string
	for _, m := range all {
		if m.ID == fixedModel.ID {
			fixedRevision = m.Revision
		}
	}
	fixedPreview := generation.VoicePreviewInput{RequestID: uid(), ModelID: fixedModel.ID, TemplateRevision: fixedRevision, VoiceID: fixed.Voices[0].ID}
	out = request("POST", "/api/v1/audio-voice-previews", fixedPreview, token, 201)
	var fixedTask generation.Task
	_ = json.Unmarshal(out.Body.Bytes(), &fixedTask)
	waitTask(fixedTask.ID)
	badFixed := fixedPreview
	badFixed.RequestID = uid()
	badFixed.VoiceID = list(token)[0].ID
	request("POST", "/api/v1/audio-voice-previews", badFixed, token, 400)
	input.RequestID = uid()
	input.ModelID = fixedModel.ID
	input.TemplateRevision = fixedRevision
	request("POST", "/api/v1/audio-voice-clones", input, token, 400)
	if addr := os.Getenv("VOICE_LIBRARY_UI"); addr != "" {
		if !strings.HasPrefix(addr, "127.0.0.1:") {
			t.Fatal("loopback fixture only")
		}
		system := list(token)[0]
		node.ID = uid()
		node.Data.Audio.VoiceID = system.ID
		node.Data.Prompt = "音色库浏览器验收"
		doc, e := canvases.Save(ctx, "voice-library-user", canvasID, canvas.Batch{RequestID: uid(), Access: access, BaseRevision: saved.Canvas.Revision + 1, Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}})
		if e != nil {
			t.Fatal(e)
		}
		_ = doc
		listener, e := net.Listen("tcp", addr)
		if e != nil {
			t.Fatal(e)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		go func() { _ = server.Serve(listener) }()
		defer server.Close()
		t.Log("VOICE_LIBRARY_UI_READY", canvasID, node.ID)
		for {
			if _, e := os.Stat(os.Getenv("VOICE_LIBRARY_UI_STOP")); e == nil {
				break
			}
			select {
			case <-ctx.Done():
				t.Fatal("fixture timeout")
			case <-time.After(200 * time.Millisecond):
			}
		}
	}
}
