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
	"math"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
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
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestAudioToolsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	uid := func() string {
		var b [16]byte
		if _, err := rand.Read(b[:]); err != nil {
			t.Fatal(err)
		}
		b[6] = b[6]&15 | 64
		b[8] = b[8]&63 | 128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	hash, _ := auth.HashPassword("Audio tools fixture 123!")
	for _, id := range []string{"audio-tools-user", "audio-tools-other"} {
		if err = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	defer func() {
		db.ORM.Exec("DELETE FROM canvas_nodes WHERE canvas_id IN (SELECT id FROM canvases WHERE owner_id LIKE 'audio-tools-%')")
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'audio-tools-%'")
	}()
	accounts := auth.New(db.ORM, "http://127.0.0.1:3134", nil)
	_, token, _ := accounts.Login(ctx, "audio-tools-user@example.test", "Audio tools fixture 123!")
	_, other, _ := accounts.Login(ctx, "audio-tools-other@example.test", "Audio tools fixture 123!")
	store, _ := storage.NewLocal(t.TempDir())
	canvases := canvas.New(db.ORM)
	service := &assets.Service{DB: db.ORM, Storage: store, Canvases: canvases}
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{19}, 32)))
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, &generation.Service{DB: db, Storage: store, Canvases: canvases})
	canvasapi.Register(router, accounts, canvases)
	agentapi.Register(router, accounts, &agent.Service{DB: db, Models: modelService})
	// A real PCM16 tone, not a MIME-only fixture. Browser export is checked separately.
	wav := func(seconds int) []byte {
		const rate = 8000
		data := make([]byte, 44+seconds*rate*2)
		copy(data, "RIFF")
		binary.LittleEndian.PutUint32(data[4:], uint32(len(data)-8))
		copy(data[8:], "WAVEfmt ")
		binary.LittleEndian.PutUint32(data[16:], 16)
		binary.LittleEndian.PutUint16(data[20:], 1)
		binary.LittleEndian.PutUint16(data[22:], 1)
		binary.LittleEndian.PutUint32(data[24:], rate)
		binary.LittleEndian.PutUint32(data[28:], rate*2)
		binary.LittleEndian.PutUint16(data[32:], 2)
		binary.LittleEndian.PutUint16(data[34:], 16)
		copy(data[36:], "data")
		binary.LittleEndian.PutUint32(data[40:], uint32(len(data)-44))
		for frame := 0; frame < seconds*rate; frame++ {
			binary.LittleEndian.PutUint16(data[44+frame*2:], uint16(int16(math.Sin(float64(frame)*2*math.Pi*440/rate)*12000)))
		}
		return data
	}
	upload := func(in assets.MediaUploadInput, data []byte, session string, csrf bool, want int) assets.Asset {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		raw, _ := json.Marshal(in)
		_ = form.WriteField("input", string(raw))
		file, _ := form.CreateFormFile("file", "untrusted-name.mp3")
		_, _ = file.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", "/api/v1/media-assets/upload", &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		if session != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("upload got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var result assets.Asset
		if want == 201 {
			if err := json.Unmarshal(out.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
		}
		return result
	}
	canvasID, sessionID := uid(), uid()
	if _, err = canvases.Create(ctx, "audio-tools-user", canvasID, "音频工具"); err != nil {
		t.Fatal(err)
	}
	lease, err := canvases.Claim(ctx, "audio-tools-user", canvasID, canvas.LeaseInput{SessionID: sessionID})
	if err != nil {
		t.Fatal(err)
	}
	access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
	in := assets.MediaUploadInput{RequestID: uid(), CanvasID: canvasID, SessionID: sessionID, LeaseGeneration: lease.Generation, Kind: "audio", Purpose: "upload"}
	data := wav(8)
	upload(in, data, "", true, 401)
	upload(in, data, token, false, 403)
	upload(in, data, other, true, 404)
	bad := in
	bad.CanvasRevision++
	upload(bad, data, token, true, 409)
	bad = in
	bad.LeaseGeneration++
	upload(bad, data, token, true, 423)
	upload(in, data[:44], token, true, 400)
	original := upload(in, data, token, true, 201)
	if original.ContentType != "audio/wav" || original.ByteSize != int64(len(data)) {
		t.Fatal("WAV metadata")
	}
	if upload(in, data, token, true, 201).ID != original.ID {
		t.Fatal("duplicate upload")
	}
	upload(in, wav(7), token, true, 409)
	source := canvas.Node{ID: uid(), Type: "audio", SchemaVersion: 1, Name: "原音频", Position: canvas.Point{X: 100, Y: 100}, Size: canvas.Size{Width: 350, Height: 132}, Data: canvas.Data{AssetID: original.ID}}
	saved, err := canvases.Save(ctx, "audio-tools-user", canvasID, canvas.Batch{Access: access, RequestID: uid(), Nodes: canvas.NodeBatch{Create: []canvas.Node{source}}})
	if err != nil {
		t.Fatal(err)
	}
	trim := in
	trim.RequestID, trim.CanvasRevision, trim.NodeID, trim.SourceAssetID, trim.Purpose = uid(), saved.Canvas.Revision, source.ID, original.ID, "trim-audio"
	bad = trim
	bad.SourceAssetID = uid()
	upload(bad, wav(3), token, true, 409)
	bad = trim
	bad.NodeID = uid()
	upload(bad, wav(3), token, true, 404)
	bad = trim
	bad.Kind = "video"
	upload(bad, wav(3), token, true, 400)
	mp3, err := os.ReadFile("../../storage/testdata/sample.mp3")
	if err != nil {
		t.Fatal(err)
	}
	upload(trim, mp3, token, true, 400)
	result := upload(trim, wav(3), token, true, 201)
	if upload(trim, wav(3), token, true, 201).ID != result.ID {
		t.Fatal("duplicate trim")
	}
	if err = platform.CheckStorage(db.ORM, "audio-tools-user", platform.ResourcePolicy{AssetCount: 2}, 1); err == nil {
		t.Fatal("audio missing from quota")
	}
	output := source
	output.ID, output.Name, output.Data.AssetID = uid(), "裁剪-原音频", result.ID
	edge := canvas.Edge{ID: uid(), Source: source.ID, Target: output.ID, SourcePort: "audio", TargetPort: "source-media"}
	batch := canvas.Batch{Access: access, RequestID: uid(), BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Create: []canvas.Node{output}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{edge}}}
	// All ordinary audio edges remain prohibited; only audio-to-audio provenance is added.
	invalid := batch
	invalid.Edges.Create = []canvas.Edge{edge}
	invalid.Edges.Create[0].TargetPort = "reference-audio"
	if _, err = canvases.Save(ctx, "audio-tools-user", canvasID, invalid); !errors.Is(err, canvas.ErrInvalid) {
		t.Fatal("ordinary audio edge accepted", err)
	}
	if err = db.ORM.Exec(`CREATE FUNCTION audio_tools_reject() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture rejection'; END $$ LANGUAGE plpgsql`).Error; err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Exec(`CREATE TRIGGER audio_tools_reject BEFORE INSERT ON canvas_node_audio_assets FOR EACH ROW EXECUTE FUNCTION audio_tools_reject()`).Error; err != nil {
		t.Fatal(err)
	}
	if _, err = canvases.Save(ctx, "audio-tools-user", canvasID, batch); err == nil {
		t.Fatal("index rollback expected")
	}
	db.ORM.Exec("DROP TRIGGER audio_tools_reject ON canvas_node_audio_assets")
	db.ORM.Exec("DROP FUNCTION audio_tools_reject()")
	doc, err := canvases.Get(ctx, "audio-tools-user", canvasID)
	if err != nil || doc.Canvas.Revision != saved.Canvas.Revision || len(doc.Nodes) != 1 || len(doc.Edges) != 0 {
		t.Fatal("partial canvas write", err)
	}
	var receipts int64
	db.ORM.Table("canvas_save_requests").Where("canvas_id = ? AND request_id = ?", canvasID, batch.RequestID).Count(&receipts)
	if receipts != 0 {
		t.Fatal("partial canvas receipt")
	}
	if _, err = canvases.Save(ctx, "audio-tools-user", canvasID, batch); err != nil {
		t.Fatal(err)
	}
	if _, err = canvases.Save(ctx, "audio-tools-user", canvasID, batch); err != nil {
		t.Fatal("save retry", err)
	}
	doc, err = canvases.Get(ctx, "audio-tools-user", canvasID)
	if err != nil || len(doc.Nodes) != 2 || len(doc.Edges) != 1 {
		t.Fatal("audio restore", err)
	}
	for _, n := range doc.Nodes {
		if n.Result == nil || n.Result.ContentType != "audio/wav" || n.Result.ID != n.Data.AssetID || n.Result.URL == "" {
			t.Fatal("missing authorized WAV")
		}
	}
	for _, a := range []assets.Asset{original, result} {
		for _, session := range []string{token, other} {
			req := httptest.NewRequest("GET", a.URL+"?download=1", nil)
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
			req.Header.Set("Range", "bytes=0-43")
			out := httptest.NewRecorder()
			router.ServeHTTP(out, req)
			if session == other {
				if out.Code != 404 {
					t.Fatal("audio ownership bypass")
				}
			} else if out.Code != 206 || out.Body.Len() != 44 || out.Header().Get("Content-Type") != "audio/wav" || !strings.Contains(out.Header().Get("Content-Disposition"), ".wav") {
				t.Fatal("WAV range/download", out.Code, out.Header())
			}
		}
	}
	// Receipt insertion failure rolls back the new audio row and upload usage together.
	var before, after int64
	db.ORM.Table("audio_assets").Where("user_id = ?", "audio-tools-user").Count(&before)
	var usageBefore platform.UploadUsage
	db.ORM.Where("user_id = ?", "audio-tools-user").Take(&usageBefore)
	db.ORM.Exec(`CREATE FUNCTION audio_tools_reject() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture rejection'; END $$ LANGUAGE plpgsql`)
	db.ORM.Exec(`CREATE TRIGGER audio_tools_reject BEFORE INSERT ON media_upload_requests FOR EACH ROW EXECUTE FUNCTION audio_tools_reject()`)
	rejected := in
	rejected.RequestID, rejected.CanvasRevision = uid(), doc.Canvas.Revision
	if _, err = service.UploadMedia(ctx, "audio-tools-user", rejected, wav(1)); err == nil {
		t.Fatal("receipt rollback expected")
	}
	db.ORM.Exec("DROP TRIGGER audio_tools_reject ON media_upload_requests")
	db.ORM.Exec("DROP FUNCTION audio_tools_reject()")
	db.ORM.Table("audio_assets").Where("user_id = ?", "audio-tools-user").Count(&after)
	var usageAfter platform.UploadUsage
	db.ORM.Where("user_id = ?", "audio-tools-user").Take(&usageAfter)
	if before != after || usageBefore != usageAfter {
		t.Fatal("partial upload or usage write")
	}
	if _, err = canvases.Claim(ctx, "audio-tools-user", canvasID, canvas.LeaseInput{SessionID: uid(), Takeover: true}); err != nil {
		t.Fatal(err)
	}
	if upload(trim, wav(3), token, true, 201).ID != result.ID {
		t.Fatal("lost response cannot recover after takeover")
	}
	rejected.RequestID = uid()
	upload(rejected, wav(1), token, true, 423)
	var tasks int64
	db.ORM.Model(&generation.Task{}).Where("user_id = ?", "audio-tools-user").Count(&tasks)
	if tasks != 0 {
		t.Fatal("local audio edit created billable task")
	}
	// Opt-in UI fixture serves the production handlers and isolated DB; it never bypasses auth.
	if addr := os.Getenv("AUDIO_TOOLS_UI"); addr != "" {
		if addr != "127.0.0.1:18195" {
			t.Fatal("loopback fixture only")
		}
		id, session := uid(), uid()
		if _, err = canvases.Create(ctx, "audio-tools-user", id, "音频验收"); err != nil {
			t.Fatal(err)
		}
		l, err := canvases.Claim(ctx, "audio-tools-user", id, canvas.LeaseInput{SessionID: session})
		if err != nil {
			t.Fatal(err)
		}
		input := assets.MediaUploadInput{RequestID: uid(), CanvasID: id, SessionID: session, LeaseGeneration: l.Generation, Kind: "audio", Purpose: "upload"}
		a, err := service.UploadMedia(ctx, "audio-tools-user", input, data)
		if err != nil {
			t.Fatal(err)
		}
		source.ID, source.Data.AssetID = uid(), a.ID
		source.Position = canvas.Point{X: 400, Y: 250}
		if _, err = canvases.Save(ctx, "audio-tools-user", id, canvas.Batch{Access: canvas.Access{SessionID: session, Generation: l.Generation}, RequestID: uid(), Nodes: canvas.NodeBatch{Create: []canvas.Node{source}}}); err != nil {
			t.Fatal(err)
		}
		if err = canvases.Release(ctx, "audio-tools-user", id, canvas.Access{SessionID: session, Generation: l.Generation}); err != nil {
			t.Fatal(err)
		}
		listener, err := net.Listen("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("AUDIO_TOOLS_UI_READY", id)
		deadline := time.Now().Add(20 * time.Minute)
		for time.Now().Before(deadline) {
			if _, err := os.Stat(os.Getenv("AUDIO_TOOLS_UI_STOP")); err == nil {
				break
			}
			time.Sleep(time.Second)
		}
	}
}
