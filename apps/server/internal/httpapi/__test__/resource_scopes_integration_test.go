package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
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
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/teams"
)

func TestResourceScopesIntegration(t *testing.T)  { resourceScopesScenario(t, false) }
func TestCreditExecutionIntegration(t *testing.T) { resourceScopesScenario(t, true) }
func resourceScopesScenario(t *testing.T, billing bool) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(database.Migrate(ctx, db))
	must(database.Migrate(ctx, db))
	var sequence atomic.Int64
	uid := func() string { return fmt.Sprintf("b3430000-0000-4000-8000-%012d", sequence.Add(1)) }
	const password = "Resource scope fixture 123!"
	hash, err := auth.HashPassword(password)
	must(err)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3043", nil)
	accounts.AdminPublicURL = "http://127.0.0.1:3044"
	actor := func(name string) string { return "scope2-" + name }
	tokens := map[string]string{}
	for _, name := range []string{"owner", "editor", "viewer", "outside"} {
		role := "user"
		if name == "outside" {
			role = "admin"
		}
		u := auth.User{ID: actor(name), Email: actor(name) + "@example.test", Role: role, PasswordHash: hash}
		must(db.ORM.Create(&u).Error)
		must(scope.EnsurePersonal(db.ORM, u.ID))
		_, raw, err := accounts.Login(ctx, u.Email, password)
		must(err)
		tokens[name] = raw
	}
	teamService := &teams.Service{DB: db.ORM}
	teamID, otherTeamID := uid(), uid()
	_, err = teamService.Create(ctx, actor("owner"), teamID, "团队资源验收")
	must(err)
	_, err = teamService.Create(ctx, actor("owner"), otherTeamID, "另一团队")
	must(err)
	join := func(team, name, role string) {
		t.Helper()
		d, e := teamService.Get(ctx, actor("owner"), team)
		must(e)
		must(teamService.Invite(ctx, actor("owner"), team, d.Team.Version, actor(name)+"@example.test", role))
		rows, e := teamService.Inbox(ctx, actor(name))
		must(e)
		for _, row := range rows {
			if row.TeamID == team {
				must(teamService.Respond(ctx, actor(name), row.ID, true))
				return
			}
		}
		t.Fatal("invitation missing")
	}
	join(teamID, "editor", "editor")
	join(teamID, "viewer", "viewer")
	join(otherTeamID, "editor", "editor")
	scopeID := scope.TeamID(teamID)
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{43}, 32)))
	must(err)
	yes := true
	connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Scoped generation fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "scope-frozen-fixture-key", Enabled: &yes})
	must(err)
	creditService := &credits.Service{DB: db.ORM, Models: modelService}
	for _, template := range []string{"apimart:seedream-4.5", "apimart:seedance-1.5-pro", "apimart:gpt-4o-mini-tts"} {
		endpoint, err := modelService.SaveModel(
			ctx,
			"",
			models.ModelInput{ConnectionID: connection.ID, TemplateID: template, Enabled: &yes},
		)
		must(err)
		listFixture(t, creditService, actor("outside"), endpoint.ID, 0)
	}
	catalog, err := modelService.Public(ctx)
	must(err)
	var scenario atomic.Int32
	resumeRefusal := make(chan struct{})
	teamRetry := newExitRetry()
	var downloadAttempts atomic.Int32
	var picture bytes.Buffer
	pic := image.NewRGBA(image.Rect(0, 0, 32, 32))
	for y := 0; y < 32; y++ {
		for x := 0; x < 32; x++ {
			pic.SetRGBA(x, y, color.RGBA{R: uint8(x * 8), G: uint8(y * 8), B: 128, A: 255})
		}
	}
	must(png.Encode(&picture, pic))
	video, err := os.ReadFile("../../storage/testdata/sample.mp4")
	must(err)
	wav := make([]byte, 44+24000*2)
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
		binary.LittleEndian.PutUint16(wav[i:], 1234)
	}
	var posts atomic.Int32
	upstream := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		respond := func(data []byte) *http.Response {
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data))}
		}
		if req.URL.Host == "media.example.com" {
			if billing && scenario.Load() == 4 {
				return respond([]byte("not an image")), nil
			}
			if billing && scenario.Load() == 5 && downloadAttempts.Add(1) == 1 {
				return nil, io.ErrUnexpectedEOF
			}

			if req.Header.Get("Authorization") != "" {
				t.Error("credentials leaked to media")
			}
			if strings.HasSuffix(req.URL.Path, ".mp4") {
				return respond(video), nil
			}
			return respond(picture.Bytes()), nil
		}
		if req.URL.Host != "api.apimart.ai" {
			return nil, errors.New("unexpected provider host")
		}
		if req.Header.Get("Authorization") == "Bearer refused-fixture" {
			if req.Method == "GET" && req.URL.Path == "/v1/logs/requests/first-refusal" {
				return respond([]byte(`{"request_id":"first-refusal","data":[{"id":"first-refusal","type":"consume",` +
					`"cost_usd":0.02,"cost_credits":0.2}]}`)), nil
			}
			posts.Add(1)
			reply := respond([]byte(`{"error":"refused"}`))
			reply.StatusCode = http.StatusTooManyRequests
			if scenario.Load() == 0 {
				reply.Header.Set("X-Oneapi-Request-Id", "first-refusal")
			}
			if scenario.Load() == 8 {
				reply.StatusCode = http.StatusRequestTimeout
			}
			if scenario.Load() == 10 {
				select {
				case teamRetry.started <- struct{}{}:
				default:
				}
				select {
				case <-teamRetry.resume:
				case <-req.Context().Done():
					return nil, req.Context().Err()
				}
			}
			if scenario.Load() == 9 {
				select {
				case <-resumeRefusal:
				case <-req.Context().Done():
					return nil, req.Context().Err()
				}
			}
			return reply, nil
		}
		if req.Header.Get("Authorization") != "Bearer scope-frozen-fixture-key" {
			t.Error("accepted task did not retain its credential snapshot")
		}
		if req.URL.Path == "/v1/uploads/images" {
			return respond([]byte(`{"code":200,"data":{"url":"https://media.example.com/input.png"}}`)), nil
		}
		if req.URL.Path == "/v1/pricing/model" && req.Method == "GET" {
			return respond([]byte(`{"currency":"USD","unit":"per_image","total_usd":0.036,` +
				`"price_source":"membership","spec_source":"request"}`)), nil
		}
		if id, ok := strings.CutPrefix(req.URL.Path, "/v1/logs/requests/"); ok && req.Method == "GET" {
			if scenario.Load() == 7 {
				return respond([]byte(fmt.Sprintf(`{"request_id":%q,"data":[]}`, id))), nil
			}
			body := fmt.Sprintf(`{"request_id":%q,"data":[{"id":%q,"type":"consume",`+
				`"prompt_tokens":120,"completion_tokens":40,"cache_tokens":20,`+
				`"cost_usd":0.032254,"cost_credits":0.32254}]}`,
				id, id)
			return respond([]byte(body)), nil
		}
		if req.Method == "POST" {
			n := posts.Add(1)
			if billing && scenario.Load() == 1 {
				v := respond([]byte(`{"error":{"message":"rejected"}}`))
				v.StatusCode = 400
				return v, nil
			}
			if billing && scenario.Load() == 2 {
				return nil, io.ErrUnexpectedEOF
			}

			if req.URL.Path == "/v1/audio/speech" {
				return respond(wav), nil
			}
			prefix := "image"
			if req.URL.Path == "/v1/videos/generations" {
				prefix = "video"
			}
			return respond([]byte(fmt.Sprintf(`{"code":200,"data":[{"task_id":"%s_%d","status":"submitted"}]}`, prefix, n))), nil
		}
		if billing && scenario.Load() == 3 {
			return respond([]byte(`{"code":200,"data":{"status":"failed","error":{"message":"failed"}}}`)), nil
		}
		if billing && scenario.Load() == 6 {
			return respond([]byte(`{"code":200,"data":{"status":"processing"}}`)), nil
		}
		kind, file := "images", "scope.png"
		if strings.Contains(req.URL.Path, "video_") {
			kind, file = "videos", "scope.mp4"
		}
		return respond([]byte(fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed","result":{"%s":[{"url":["https://media.example.com/%s"]}]}}}`, strings.TrimPrefix(req.URL.Path, "/v1/tasks/"), kind, file))), nil
	})}}
	store, err := storage.NewLocal(t.TempDir())
	must(err)
	canvases := canvas.New(db.ORM)
	media := generation.New(db, modelService, upstream, store)
	media.Canvases = canvases
	queue, err := jobs.New(db, slog.New(slog.NewTextHandler(io.Discard, nil)), media.Register)
	must(err)
	media.Queue = queue
	defer queue.StopAndCancel(context.Background())
	r := httpapi.New(
		func(ctx context.Context) error { return database.Ready(ctx, db) },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	registerModelRoutes(r, accounts, modelService)
	gatewayapi.Register(r, accounts, modelService.Directory, upstream)
	creditsapi.Register(r, accounts, modelService, upstream, nil)
	platformapi.Register(r, accounts, &platform.Service{DB: db.ORM}, store, modelService)
	mediaapi.Register(r, accounts, media)
	if billing {
		agentapi.Register(r, accounts, &agent.Service{DB: db, Models: modelService, Media: media})
	}
	toolsapi.Register(r, accounts, media)
	canvasapi.Register(r, accounts, canvases)

	// This older scope fixture now speaks the explicit team collaboration
	// protocol. Dedicated collaboration tests cover missing/forged proofs.
	enrich := func(name, id string, a canvas.Access, acquire []string) (canvas.Access, int64) {
		doc, e := canvases.Get(ctx, actor(name), id)
		if e != nil || !strings.HasPrefix(doc.Canvas.ScopeID, "team:") {
			return a, 0
		}
		if len(acquire) > 0 {
			must(canvases.LockNodes(ctx, actor(name), id, canvas.LockInput{Access: a, NodeIDs: acquire}))
		}
		state, e := canvases.Sync(ctx, actor(name), id, canvas.SyncInput{Access: a, After: doc.Canvas.Revision})
		if e != nil {
			return a, doc.Canvas.Revision
		}
		a.Collaboration = &canvas.WriteContext{Protocol: 1, Nodes: map[string]int64{}, Edges: map[string]int64{}, Locks: map[string]int64{}}
		for _, n := range doc.Nodes {
			a.Collaboration.Nodes[n.ID] = n.Version
		}
		for _, n := range doc.Edges {
			a.Collaboration.Edges[n.ID] = n.Version
		}
		for _, l := range state.Locks {
			if l.SessionID != nil && *l.SessionID == a.SessionID {
				a.Collaboration.Locks[l.NodeID] = l.Generation
			}
		}
		return a, doc.Canvas.Revision
	}
	acceptedInputs := map[string]generation.Input{}
	request := func(method, path, name string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		approval := ""
		if confirmed, ok := body.(approvedSubmission); ok {
			body, approval = confirmed.body, confirmed.id
		}
		if in, ok := body.(canvas.Batch); ok && want != 423 {
			parts := strings.Split(path, "/")
			if len(parts) > 4 {
				ids := append([]string{}, in.Nodes.Delete...)
				for _, v := range in.Nodes.Update {
					ids = append(ids, v.ID)
				}
				in.Access, _ = enrich(name, parts[4], in.Access, ids)
				body = in
			}
		}
		if in, ok := body.(generation.Input); ok {
			key := name + ":" + in.RequestID
			if old, exists := acceptedInputs[key]; exists {
				in.Collaboration, in.CanvasRevision = old.Collaboration, old.CanvasRevision
			} else if want == 201 || want == 500 {
				access, rev := enrich(name, in.CanvasID, canvas.Access{SessionID: in.SessionID, Generation: in.LeaseGeneration}, nil)
				if access.Collaboration != nil {
					in.Collaboration, in.CanvasRevision = access.Collaboration, rev
				}
				acceptedInputs[key] = in
			}
			body = in
		}
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if approval != "" {
			req.Header.Set("X-OpenGenCanvas-Credit-Confirmation", approval)
		}
		if name != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[name]})
		}
		if method != "GET" {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		generationInput, _ := body.(generation.Input)
		if approval == "" && want >= 200 && want < 300 && out.Code == 409 && generationInput.QuoteID == "" {
			out = approveTestSubmission(t, r, req, raw, out)
		}
		if out.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out
	}
	create := func(name, space string) string {
		t.Helper()
		id := uid()
		request("PUT", "/api/v1/canvases/"+id, name, map[string]any{"name": "资源画布", "scopeId": space}, 201)
		return id
	}
	canvasID := create("editor", scopeID)
	privateID := create("editor", scope.PersonalID(actor("editor")))
	otherID := create("editor", scope.TeamID(otherTeamID))
	page := uid()
	lease, err := canvases.Claim(ctx, actor("editor"), canvasID, canvas.LeaseInput{SessionID: page})
	must(err)
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	var revision int64
	save := func(name, id string, access canvas.Access, rev int64, nodes []canvas.Node, want int) canvas.BatchResult {
		t.Helper()
		batch := canvas.Batch{Access: access, RequestID: uid(), BaseRevision: rev, Nodes: canvas.NodeBatch{Create: nodes}}
		out := request("POST", "/api/v1/canvases/"+id+"/batch", name, batch, want)
		var result canvas.BatchResult
		if want == 200 {
			must(json.Unmarshal(out.Body.Bytes(), &result))
		}
		return result
	}
	upload := func(name, id, space, kind string, access canvas.Access, rev int64, data []byte, want int) assets.Asset {
		t.Helper()
		input := assets.MediaUploadInput{ScopeID: space, RequestID: uid(), CanvasID: id, CanvasRevision: rev, SessionID: access.SessionID, LeaseGeneration: access.Generation, Kind: kind, Purpose: "upload"}
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		raw, _ := json.Marshal(input)
		must(form.WriteField("input", string(raw)))
		file, err := form.CreateFormFile("file", "fixture")
		must(err)
		_, err = file.Write(data)
		must(err)
		must(form.Close())
		req := httptest.NewRequest("POST", "/api/v1/media-assets/upload", &body)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[name]})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("upload %s got %d want %d: %s", kind, out.Code, want, out.Body.String())
		}
		var a assets.Asset
		if want == 201 {
			must(json.Unmarshal(out.Body.Bytes(), &a))
		}
		return a
	}
	uploaded := map[string]assets.Asset{}
	var peerImage assets.Asset
	var referenceNodeID string
	t.Run("scope lists uploads download authorization and readonly roles", func(t *testing.T) {
		out := request("GET", "/api/v1/canvases?scopeId="+url.QueryEscape(scopeID), "owner", nil, 200)
		if !strings.Contains(out.Body.String(), canvasID) || strings.Contains(out.Body.String(), privateID) {
			t.Fatal("canvas scope filter failed")
		}
		request("GET", "/api/v1/canvases/"+canvasID, "outside", nil, 404)
		var read canvas.Document
		must(json.Unmarshal(request("GET", "/api/v1/canvases/"+canvasID, "viewer", nil, 200).Body.Bytes(), &read))
		if read.Canvas.CanEdit || read.Canvas.ScopeID != scopeID {
			t.Fatal("readonly scope metadata")
		}
		readonly, err := canvases.Claim(ctx, actor("viewer"), canvasID, canvas.LeaseInput{SessionID: uid(), Takeover: true})
		must(err)
		if readonly.Editable || readonly.CanEdit {
			t.Fatal("viewer obtained lease")
		}
		request("PUT", "/api/v1/canvases/"+uid(), "viewer", map[string]any{"scopeId": scopeID, "name": "forged"}, 403)
		save("viewer", canvasID, access, 0, nil, 403)
		for _, kind := range []string{"image", "video", "audio"} {
			data := picture.Bytes()
			if kind == "video" {
				data = video
			}
			if kind == "audio" {
				data = wav
			}
			a := upload("editor", canvasID, scopeID, kind, access, 0, data, 201)
			uploaded[kind] = a
			if a.ScopeID != scopeID {
				t.Fatal("upload lost team scope")
			}
			request("GET", a.URL, "owner", nil, 200)
			request("GET", a.URL, "viewer", nil, 200)
			request("GET", a.URL, "outside", nil, 404)
			out := request("GET", "/api/v1/media-assets?scopeId="+url.QueryEscape(scopeID)+"&kind="+kind, "viewer", nil, 200)
			if !strings.Contains(out.Body.String(), a.ID) {
				t.Fatal("asset list lost peer's upload")
			}
		}
		upload("viewer", canvasID, scopeID, "image", access, 0, picture.Bytes(), 403)
		request("GET", "/api/v1/media-assets?scopeId="+url.QueryEscape(scopeID)+"&kind=image&cursor=invalid", "owner", nil, 400)
		ownerPage := uid()
		ownerLease, e := canvases.Claim(ctx, actor("owner"), canvasID, canvas.LeaseInput{SessionID: ownerPage, Takeover: true})
		must(e)
		peerImage = upload("owner", canvasID, scopeID, "image", canvas.Access{SessionID: ownerPage, Generation: ownerLease.Generation}, 0, picture.Bytes(), 201)
		editorLease, e := canvases.Claim(ctx, actor("editor"), canvasID, canvas.LeaseInput{SessionID: page, Generation: access.Generation, Takeover: true})
		must(e)
		access.Generation = editorLease.Generation

	})
	t.Run("cross scope references are rejected atomically", func(t *testing.T) {
		privatePage := uid()
		l, e := canvases.Claim(ctx, actor("editor"), privateID, canvas.LeaseInput{SessionID: privatePage})
		must(e)
		privateAsset := upload("editor", privateID, scope.PersonalID(actor("editor")), "image", canvas.Access{SessionID: privatePage, Generation: l.Generation}, 0, picture.Bytes(), 201)
		node := canvas.Node{ID: uid(), Type: "image", SchemaVersion: 1, Name: "引用", Position: canvas.Point{}, Size: canvas.Size{Width: 320, Height: 240}, Data: canvas.Data{AssetID: privateAsset.ID}}
		save("editor", canvasID, access, 0, []canvas.Node{node}, 400)
		doc, e := canvases.Get(ctx, actor("owner"), canvasID)
		must(e)
		if doc.Canvas.Revision != 0 || len(doc.Nodes) != 0 {
			t.Fatal("partial cross scope save")
		}
		node.ID = uid()
		node.Data.AssetID = uploaded["image"].ID
		save("editor", privateID, canvas.Access{SessionID: privatePage, Generation: l.Generation}, 0, []canvas.Node{node}, 400)
		otherPage := uid()
		ol, e := canvases.Claim(ctx, actor("editor"), otherID, canvas.LeaseInput{SessionID: otherPage})
		must(e)
		save("editor", otherID, canvas.Access{SessionID: otherPage, Generation: ol.Generation}, 0, []canvas.Node{node}, 400)
		node.ID = uid()
		node.Data.AssetID = peerImage.ID
		referenceNodeID = node.ID
		result := save("editor", canvasID, access, revision, []canvas.Node{node}, 200)
		revision = result.Canvas.Revision
		legacy := request("GET", "/api/v1/canvases", "editor", nil, 200)
		// The list returns only a reference to the team's image. Its small preview still
		// requires current membership, including after another member fills the cache.
		listing := request("GET", "/api/v1/canvases?scopeId="+url.QueryEscape(scopeID), "viewer", nil, 200)
		var list struct{ Canvases []canvas.Summary }
		must(json.Unmarshal(listing.Body.Bytes(), &list))
		if len(list.Canvases) != 1 || list.Canvases[0].PreviewImageAssetID != peerImage.ID ||
			strings.Contains(legacy.Body.String(), peerImage.ID) ||
			strings.Contains(listing.Body.String(), privateAsset.ID) {
			t.Fatalf("canvas cover was not scoped to the current team: %s", listing.Body.String())
		}
		thumbnailURL := peerImage.URL + "?thumbnail=64"
		thumb := request("GET", thumbnailURL, "viewer", nil, 200)
		img, err := jpeg.Decode(thumb.Body)
		must(err)
		if img.Bounds().Dx() != 64 || img.Bounds().Dy() != 64 || thumb.Header().Get("Content-Type") != "image/jpeg" {
			t.Fatal("sidebar thumbnail must be a 64-pixel JPEG")
		}
		request("GET", thumbnailURL, "outside", nil, 404)
		previewURL := peerImage.URL + "?preview=200"
		preview := request("GET", previewURL, "viewer", nil, 200)
		frame, _, err := image.Decode(preview.Body)
		must(err)
		if frame.Bounds() != pic.Bounds() || preview.Header().Get("ETag") == "" {
			t.Fatal("small previews must retain original dimensions and support revalidation")
		}
		for member, status := range map[string]int{"viewer": 304, "outside": 404} {
			req := httptest.NewRequest("GET", previewURL, nil)
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[member]})
			req.Header.Set("If-None-Match", preview.Header().Get("ETag"))
			out := httptest.NewRecorder()
			r.ServeHTTP(out, req)
			if out.Code != status {
				t.Fatalf("preview revalidation for %s returned %d", member, out.Code)
			}
		}
		request("GET", peerImage.URL+"?preview=199", "viewer", nil, 400)
		if strings.Contains(legacy.Body.String(), canvasID) || !strings.Contains(legacy.Body.String(), privateID) {
			t.Fatal("legacy personal space changed")
		}
	})
	nodes := map[string]canvas.Node{}
	inputs := map[string]generation.Input{}
	tasks := map[string]generation.Task{}
	t.Run("accepted tasks freeze team scope with actor idempotency and atomic enqueue", func(t *testing.T) {
		created := []canvas.Node{}
		for _, m := range catalog {
			params := map[string]any{}
			for _, field := range m.Fields {
				if field.Default != nil {
					params[field.Key] = field.Default
				}
			}
			n := canvas.Node{ID: uid(), Type: m.Kind, SchemaVersion: 1, Name: m.Kind, Position: canvas.Point{}, Size: canvas.Size{Width: 360, Height: 240}, Data: canvas.Data{Prompt: "团队生成 " + m.Kind, Generation: &canvas.Generation{ModelID: m.ID, TemplateRevision: m.Revision, Parameters: params, Drafts: map[string]map[string]any{}}}}
			if m.Kind == "audio" {
				n.Data.Audio = &canvas.AudioConfig{Mode: "tts", Drafts: map[string]canvas.AudioDraft{}}
			}
			nodes[m.Kind] = n
			created = append(created, n)
		}
		batch := canvas.Batch{Access: access, RequestID: uid(), BaseRevision: revision, Nodes: canvas.NodeBatch{Create: created}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: uid(), Source: referenceNodeID, Target: nodes["image"].ID, SourcePort: "image", TargetPort: "reference-image"}}}}
		out := request("POST", "/api/v1/canvases/"+canvasID+"/batch", "editor", batch, 200)
		var result canvas.BatchResult
		must(json.Unmarshal(out.Body.Bytes(), &result))
		revision = result.Canvas.Revision
		for kind, n := range nodes {
			in := generation.Input{ScopeID: scopeID, CanvasID: canvasID, CanvasRevision: revision, SessionID: page, LeaseGeneration: access.Generation, RequestID: uid(), NodeID: n.ID, ModelID: n.Data.Generation.ModelID, TemplateRevision: n.Data.Generation.TemplateRevision, Prompt: n.Data.Prompt, Parameters: n.Data.Generation.Parameters, InputAssetIDs: []string{}}
			if kind == "audio" {
				in.AudioMode = "tts"
			}
			if kind == "image" {
				in.InputAssetIDs = []string{peerImage.ID}
			}
			inputs[kind] = in
			out := request("POST", "/api/v1/"+kind+"-tasks", "editor", in, 201)
			var task generation.Task
			must(json.Unmarshal(out.Body.Bytes(), &task))
			tasks[kind] = task
			if billing && (task.Billing == nil || task.Billing.Mode != "shadow" || task.Billing.State != "reserved" || task.Billing.Amount == nil || *task.Billing.Amount != "2000") {
				t.Fatal("accepted shadow quote missing", task.Billing)
			}

			var again generation.Task
			must(json.Unmarshal(request("POST", "/api/v1/"+kind+"-tasks", "editor", in, 201).Body.Bytes(), &again))
			if again.ID != task.ID || task.ScopeID != scopeID {
				t.Fatal("scope idempotency failed")
			}
			request("GET", "/api/v1/"+kind+"-tasks/"+task.ID, "viewer", nil, 200)
			request("GET", "/api/v1/"+kind+"-tasks/"+task.ID, "outside", nil, 404)
			list := request("GET", "/api/v1/"+kind+"-tasks?scopeId="+url.QueryEscape(scopeID), "owner", nil, 200)
			if !strings.Contains(list.Body.String(), task.ID) {
				t.Fatal("peer task missing")
			}
			forged := in
			forged.RequestID = uid()
			forged.ScopeID = scope.PersonalID(actor("editor"))
			request("POST", "/api/v1/"+kind+"-tasks", "editor", forged, 409)
			viewerInput := in
			viewerInput.RequestID = uid()
			request("POST", "/api/v1/"+kind+"-tasks", "viewer", viewerInput, 403)
		}
		must(db.ORM.Exec(`CREATE FUNCTION reject_scope_job()
 RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.kind='opengencanvas.image.v1' THEN RAISE EXCEPTION 'scope test'; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER reject_scope_job BEFORE INSERT ON river_job
 FOR EACH ROW EXECUTE FUNCTION reject_scope_job()`).Error)
		bad := inputs["image"]
		bad.RequestID = uid()
		request("POST", "/api/v1/image-tasks", "editor", bad, 500)
		must(db.ORM.Exec("DROP TRIGGER reject_scope_job ON river_job; DROP FUNCTION reject_scope_job()").Error)
		var n int64
		must(db.ORM.Model(&generation.Task{}).Where("user_id=? AND request_id=?", actor("editor"), bad.RequestID).Count(&n).Error)
		if n != 0 {
			t.Fatal("task persisted after queue failure")
		}
		must(db.ORM.Table("resource_reservations").Where("scope_id=?", scopeID).Count(&n).Error)
		if n != 3 {
			t.Fatal("reservation partially committed", n)
		}
		must(db.ORM.Table("canvas_nodes").Where("canvas_id=? AND id=? AND last_task_id=?", canvasID, nodes["image"].ID, tasks["image"].ID).Count(&n).Error)
		if n != 1 {
			t.Fatal("failed task replaced node binding")
		}
	})
	if billing {
		for _, m := range catalog {
			_, err := creditService.Publish(ctx, actor("outside"), m.ID, credits.PriceInput{Version: 1, TemplateRevision: m.Revision, Rules: []credits.Rule{{When: map[string]any{}, Unit: "request", Rate: "7000"}}})
			must(err)
		}
	}
	var ownerAccess canvas.Access
	t.Run("lease actor binding takeover and membership revocation", func(t *testing.T) {
		same, err := canvases.Claim(ctx, actor("owner"), canvasID, canvas.LeaseInput{SessionID: page, Generation: access.Generation})
		if err != canvas.ErrReadOnly || same.Editable {
			t.Fatal("shared UUID bypassed actor binding", err)
		}
		save("owner", canvasID, access, revision, nil, 423)
		d, err := teamService.Get(ctx, actor("owner"), teamID)
		must(err)
		must(teamService.ChangeMember(ctx, actor("owner"), teamID, actor("editor"), "", d.Team.Version, true))
		request("GET", "/api/v1/canvases/"+canvasID, "editor", nil, 404)
		request("GET", "/api/v1/image-tasks/"+tasks["image"].ID, "editor", nil, 404)
		request("GET", uploaded["image"].URL, "editor", nil, 404)
		ownerPage := uid()
		l, err := canvases.Claim(ctx, actor("owner"), canvasID, canvas.LeaseInput{SessionID: ownerPage})
		must(err)
		if !l.Editable || !l.Collaboration {
			t.Fatal("revoked lease kept team occupied")
		}
		ownerAccess = canvas.Access{SessionID: ownerPage, Generation: l.Generation}
		batch := canvas.Batch{Access: ownerAccess, RequestID: uid(), BaseRevision: revision, Nodes: canvas.NodeBatch{Delete: []string{nodes["video"].ID}}}
		out := request("POST", "/api/v1/canvases/"+canvasID+"/batch", "owner", batch, 200)
		var saved canvas.BatchResult
		must(json.Unmarshal(out.Body.Bytes(), &saved))
		revision = saved.Canvas.Revision
	})
	var queueStarted bool
	t.Run("workers finish accepted team jobs after removal and archive", func(t *testing.T) {
		d, err := teamService.Get(ctx, actor("owner"), teamID)
		must(err)
		must(teamService.Update(ctx, actor("owner"), teamID, d.Team.Version, d.Team.Name, true))
		in := inputs["image"]
		in.RequestID = uid()
		request("POST", "/api/v1/image-tasks", "owner", in, 403)
		_, err = modelService.SaveConnection(ctx, connection.ID, models.ConnectionInput{Name: connection.Name, Provider: connection.Provider, BaseURL: connection.BaseURL, APIKey: "rotated-unused-key", Enabled: imagePtr(false), Version: connection.Version})
		must(err)
		must(queue.Start(ctx))
		queueStarted = true

		for kind, task := range tasks {
			deadline := time.Now().Add(40 * time.Second)
			for {
				current, err := media.Get(ctx, actor("owner"), task.ID)
				must(err)
				if current.Status == "succeeded" {
					if current.ScopeID != scopeID || current.Result == nil || current.Result.ScopeID != scopeID {
						t.Fatal("worker archived into creator's personal space", kind, current.Status)
					}
					request("GET", current.Result.URL, "viewer", nil, 200)
					request("GET", current.Result.URL, "editor", nil, 404)
					var stored generation.Task
					must(db.ORM.First(&stored, "id=?", task.ID).Error)
					if stored.UserID != actor("editor") {
						t.Fatal("actor was replaced with owner")
					}
					break
				}
				if current.Status == "failed" || current.Status == "uncertain" || time.Now().After(deadline) {
					t.Fatalf("%s task stopped at %s: %s", kind, current.Status, current.ErrorCode)
				}
				time.Sleep(50 * time.Millisecond)
			}
		}
		if posts.Load() != 3 {
			t.Fatal("upstream submission repeated", posts.Load())
		}
		var n int64
		must(db.ORM.Table("resource_reservations").Where("scope_id=?", scopeID).Count(&n).Error)
		if n != 0 {
			t.Fatal("reservations retained")
		}
		doc, err := canvases.Get(ctx, actor("viewer"), canvasID)
		must(err)
		if doc.Canvas.CanEdit {
			t.Fatal("archived canvas writable")
		}
		for _, node := range doc.Nodes {
			if node.ID == nodes["video"].ID {
				t.Fatal("worker recreated deleted node")
			}
			if node.ID != referenceNodeID && node.Data.AssetID != "" {
				t.Fatal("worker wrote node draft")
			}
		}
		result := tasks["image"]
		if err := db.ORM.Table("image_assets").Where("task_id=?", result.ID).Update("scope_id", scope.TeamID(otherTeamID)).Error; err == nil {
			t.Fatal("database allowed cross-scope task output")
		}
		d, err = teamService.Get(ctx, actor("owner"), teamID)
		must(err)
		must(teamService.Update(ctx, actor("owner"), teamID, d.Team.Version, d.Team.Name, false))
	})
	if billing {
		t.Run("shadow lifecycle freezes price and never spends real balances", func(t *testing.T) {
			for kind, accepted := range tasks {
				current, err := media.Get(ctx, actor("owner"), accepted.ID)
				must(err)
				if current.Billing == nil || current.Billing.State != "settled" || current.Billing.Consumed == nil || *current.Billing.Consumed != "2000" || current.Billing.PriceRevisionID == nil || *current.Billing.PriceRevisionID != *accepted.Billing.PriceRevisionID {
					t.Fatal(kind, current.Billing)
				}
			}
			for _, table := range []string{"credit_accounts", "credit_operations", "credit_entries", "credit_reservations"} {
				var n int64
				must(db.ORM.Table(table).Count(&n).Error)
				if n != 0 {
					t.Fatal("shadow wrote monetary ledger", table, n)
				}
			}
		})
		must(db.ORM.Take(&connection, "id=?", connection.ID).Error)
		_, err = modelService.SaveConnection(ctx, connection.ID, models.ConnectionInput{
			Name: connection.Name, Provider: connection.Provider, BaseURL: connection.BaseURL,
			APIKey: "scope-frozen-fixture-key", Enabled: &yes, Version: connection.Version,
		})
		must(err)
		var imageModel models.PublicModel
		for _, m := range catalog {
			if m.Kind == "image" {
				imageModel = m
			}
		}
		makeModelInput := func(imageModel models.PublicModel, prompt string) generation.Input {
			cid := create("owner", scope.PersonalID(actor("owner")))
			page := uid()
			lease, err := canvases.Claim(ctx, actor("owner"), cid, canvas.LeaseInput{SessionID: page})
			must(err)
			params := map[string]any{}
			for _, f := range imageModel.Fields {
				params[f.Key] = f.Default
			}
			node := canvas.Node{ID: uid(), Type: "image", SchemaVersion: 1, Name: "图片", Position: canvas.Point{}, Size: canvas.Size{Width: 360, Height: 240}, Data: canvas.Data{Prompt: prompt, Generation: &canvas.Generation{ModelID: imageModel.ID, TemplateRevision: imageModel.Revision, Parameters: params, Drafts: map[string]map[string]any{}}}}
			saved := save("owner", cid, canvas.Access{SessionID: page, Generation: lease.Generation}, 0, []canvas.Node{node}, 200)
			return generation.Input{ScopeID: scope.PersonalID(actor("owner")), CanvasID: cid, CanvasRevision: saved.Canvas.Revision, SessionID: page, LeaseGeneration: lease.Generation, RequestID: uid(), NodeID: node.ID, ModelID: imageModel.ID, TemplateRevision: imageModel.Revision, Prompt: prompt, Parameters: params, InputAssetIDs: []string{}}
		}
		makeInput := func(prompt string) generation.Input { return makeModelInput(imageModel, prompt) }
		wait := func(id, want string) generation.Task {
			until := time.Now().Add(35 * time.Second)
			for time.Now().Before(until) {
				task, err := media.Get(ctx, actor("owner"), id)
				must(err)
				if task.Status == want {
					return task
				}
				if task.Status == "failed" || task.Status == "uncertain" || task.Status == "succeeded" {
					t.Fatalf("task %s wanted %s: %s %s", id, want, task.Status, task.ErrorCode)
				}
				time.Sleep(50 * time.Millisecond)
			}
			t.Fatal("billing task timeout")
			return generation.Task{}
		}
		t.Run("queue failure rolls task quote and shadow reservation back atomically", func(t *testing.T) {
			in := makeInput("enqueue rollback")
			before := map[string]int64{}
			for _, table := range []string{"image_tasks", "credit_quotes", "credit_execution_charges", "credit_execution_events", "resource_reservations", "river_job"} {
				var n int64
				must(db.ORM.Table(table).Count(&n).Error)
				before[table] = n
			}
			must(db.ORM.Exec(`CREATE FUNCTION reject_bill_queue() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'queue rejected'; END $$; CREATE TRIGGER reject_bill_queue BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION reject_bill_queue()`).Error)
			request("POST", "/api/v1/image-tasks", "owner", in, 500)
			must(db.ORM.Exec("DROP TRIGGER reject_bill_queue ON river_job; DROP FUNCTION reject_bill_queue()").Error)
			for table, n := range before {
				var current int64
				must(db.ORM.Table(table).Count(&current).Error)
				if current != n {
					t.Fatal("partial billing acceptance", table, n, current)
				}
			}
		})
		cases := []struct {
			mode          int32
			task, billing string
		}{
			{1, "failed", "released"},
			{2, "uncertain", "uncertain"},
			{3, "failed", "uncertain"},
			{4, "failed", "uncertain"},
			{5, "succeeded", "settled"},
		}
		for _, tc := range cases {
			t.Run(fmt.Sprintf("provider_and_archive_disposition_%d", tc.mode), func(t *testing.T) {
				scenario.Store(tc.mode)
				downloadAttempts.Store(0)
				in := makeInput(fmt.Sprintf("billing scenario %d", tc.mode))
				before := posts.Load()
				var accepted generation.Task
				must(json.Unmarshal(request("POST", "/api/v1/image-tasks", "owner", in, 201).Body.Bytes(), &accepted))
				task := wait(accepted.ID, tc.task)
				if task.Billing == nil || task.Billing.State != tc.billing || task.Billing.Amount == nil || *task.Billing.Amount != "7000" {
					t.Fatal(task.Billing)
				}
				if posts.Load() != before+1 {
					t.Fatal("paid POST repeated", posts.Load()-before)
				}
				var repeat generation.Task
				must(json.Unmarshal(request("POST", "/api/v1/image-tasks", "owner", in, 201).Body.Bytes(), &repeat))
				if repeat.ID != accepted.ID || posts.Load() != before+1 {
					t.Fatal("request retry generated again")
				}
				if tc.mode == 2 {
					var charge credits.ExecutionCharge
					must(db.ORM.First(&charge, "business_id=?", "media:"+task.ID).Error)
					body := credits.ReconcileInput{RequestID: uid(), Version: charge.Version, Outcome: "released", Reason: "上游账单确认未执行"}
					path := "/api/v1/admin/credits/executions/" + charge.ID + "/reconcile"
					request("POST", path, "viewer", body, 403)
					request("POST", path, "outside", body, 200)
					request("POST", path, "outside", body, 200)
					body.Version++
					request("POST", path, "outside", body, 409)
					body.Version--
					body.Reason = "changed"
					request("POST", path, "outside", body, 409)
				}
			})
		}
		scenario.Store(0)
		t.Run("missing parameter price is visible and never treated as free", func(t *testing.T) {
			_, err := creditService.Publish(ctx, actor("outside"), imageModel.ID, credits.PriceInput{Version: 2, TemplateRevision: imageModel.Revision, Rules: []credits.Rule{{When: map[string]any{"resolution": "4K"}, Unit: "request", Rate: "9000"}}})
			must(err)
			in := makeInput("unpriced but shadow allowed")
			var accepted generation.Task
			must(json.Unmarshal(request("POST", "/api/v1/image-tasks", "owner", in, 201).Body.Bytes(), &accepted))
			task := wait(accepted.ID, "succeeded")
			if task.Billing == nil || task.Billing.PricingStatus != "unpriced" || task.Billing.Amount != nil || task.Billing.Consumed != nil {
				t.Fatal(task.Billing)
			}
			request("GET", "/api/v1/scopes/"+url.PathEscape(scope.PersonalID(actor("owner")))+"/credit-executions?state=unpriced", "owner", nil, 200)
			request("GET", "/api/v1/scopes/"+url.PathEscape(scope.PersonalID(actor("owner")))+"/credit-executions", "viewer", nil, 404)
		})
		t.Run("enforced execution spends only the frozen charge", func(t *testing.T) {
			testEnforcedCreditExecution(t, db, request, uid, scope.PersonalID(actor("owner")),
				imageModel, makeInput, wait, &scenario, &posts)
		})
		t.Run("team batch is atomic and release follows membership", func(t *testing.T) {
			join(teamID, "editor", "editor")
			testEnforcedTeamCredits(t, request, uid, teamID, actor("editor"), imageModel, wait, &scenario)
		})
		t.Run("metered supplier prices and shadow settlement", func(t *testing.T) {
			testMeteredMediaCredits(t, request, uid, scope.PersonalID(actor("owner")),
				imageModel, makeInput, wait, &scenario, &posts)
		})
		t.Run("logical route refusal and ambiguous submission", func(t *testing.T) {
			if !queueStarted {
				must(queue.Start(ctx))
			}
			testMediaRouteAttempts(t, db, request, uid, scope.PersonalID(actor("owner")), imageModel.Revision,
				makeModelInput, wait, &scenario, &posts, resumeRefusal,
				func(model models.PublicModel, params map[string]any) {
					join(teamID, "editor", "editor")
					testExitRetry(t, r, request, uid, teamID, actor("editor"), model, params,
						teamRetry, &scenario, wait)
				})
		})
	}
	if marker := os.Getenv("RESOURCE_SCOPE_UI_DONE"); marker != "" {
		// Browser continues with the same authenticated handlers, real queue and mock provider.
		currentConnections, e := modelService.Connections(ctx)
		must(e)
		for _, current := range currentConnections {
			if current.ID == connection.ID {
				connection.Version = current.Version
			}
		}
		_, err = modelService.SaveConnection(ctx, connection.ID, models.ConnectionInput{Name: connection.Name, Provider: connection.Provider, BaseURL: connection.BaseURL, APIKey: "scope-frozen-fixture-key", Enabled: &yes, Version: connection.Version})
		must(err)
		join(teamID, "editor", "editor")
		listener, err := net.Listen("tcp", "127.0.0.1:18243")
		must(err)
		server := &http.Server{Handler: r, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("Resource scope UI ready: 127.0.0.1:18243")
		until := time.Now().Add(25 * time.Minute)
		for time.Now().Before(until) {
			if _, err := os.Stat(marker); err == nil {
				return
			}
			time.Sleep(time.Second)
		}
		t.Fatal("scope UI timed out")
	}
}
