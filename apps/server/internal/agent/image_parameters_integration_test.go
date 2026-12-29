package agent

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
)

// Real PostgreSQL, queue writes and dispatch; the upstream is simulated and never billed.
func TestImageParametersGenerationIntegration(t *testing.T) {
	f := newOrchestrationFixture(t)
	s, ctx := f.s, f.ctx
	s.RuntimePath = "fixture-not-started"
	yes := true
	conn, err := s.Models.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Image parameters fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
		APIKey: "fixture", Enabled: &yes,
	})
	requireOrchestration(t, err)
	m, err := s.Models.SaveModel(ctx, "", models.ModelInput{
		ConnectionID: conn.ID, TemplateID: "apimart:seedream-4.5", Enabled: &yes,
	})
	requireOrchestration(t, err)
	listFixtureModel(t, f, f.model.ID)
	listFixtureModel(t, f, m.ID)
	catalog, err := s.Models.Public(ctx)
	requireOrchestration(t, err)
	selected := MediaSelection{ID: m.ID, ImageParameters: &ImageParameters{Ratio: "16:9", Resolution: "4K"}}
	for _, model := range catalog {
		if model.ID == m.ID {
			selected.Revision = model.Revision
		}
	}
	store, err := storage.NewLocal(t.TempDir())
	requireOrchestration(t, err)
	var sent map[string]any
	transport := styleTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != "POST" || !strings.Contains(req.URL.Path, "images") {
			return nil, errors.New("unexpected fixture request")
		}
		if err := json.NewDecoder(req.Body).Decode(&sent); err != nil {
			return nil, err
		}
		return &http.Response{StatusCode: 400, Header: http.Header{},
			Body: io.NopCloser(strings.NewReader(`{"error":"fixture_rejection"}`))}, nil
	})
	s.Media = generation.New(s.DB, s.Models, &apimart.Client{HTTP: &http.Client{Transport: transport}}, store)
	s.Media.Canvases = canvas.New(s.DB.ORM)
	s.Queue, err = jobs.NewWithQueues(s.DB, slog.New(slog.NewTextHandler(io.Discard, nil)),
		jobs.Registration{Queue: "agents", Register: s.Register},
		jobs.Registration{Queue: "images", Register: s.Media.Register})
	requireOrchestration(t, err)
	s.Media.Queue = s.Queue
	for _, mode := range []string{"standalone", "new node", "existing node"} {
		t.Run(mode, func(t *testing.T) {
			request, submission := proposeSelectedImage(
				t,
				f,
				selected,
				mode,
				map[string]any{
					"ratio":      "1:1",
					"resolution": "2K",
				},
				map[string]any{"ratio": "9:16", "resolution": "2K"},
				map[string]any{"ratio": "16:9", "resolution": "4K"},
			)
			var approved MediaRequest
			if submission == nil {
				approved, err = s.DecideMedia(ctx, f.user, request.ID, MediaDecision{Revision: 1, Approve: true})
			} else {
				approved, err = s.SubmitCanvasMedia(ctx, f.user, request.ID, *submission)
			}
			requireOrchestration(t, err)
			if approved.GenerationTaskID == nil {
				t.Fatal("missing generation task")
			}
			sent = nil
			worker := generation.Worker{Service: s.Media}
			_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: *approved.GenerationTaskID}})
			if sent["size"] != "16:9" || sent["resolution"] != "4K" {
				t.Fatal("provider did not receive user-selected image parameters", sent)
			}
		})
	}
	t.Run("pixel size model", func(t *testing.T) {
		conn, err := s.Models.SaveConnection(
			ctx,
			"",
			models.ConnectionInput{
				Name:     "Background fixture",
				Provider: "openai-compatible",
				BaseURL:  "https://fixture.example.com/v1",
				APIKey:   "fixture",
				Enabled:  &yes,
			},
		)
		requireOrchestration(t, err)
		published, err := s.Models.SaveModel(
			ctx,
			"",
			models.ModelInput{
				ConnectionID: conn.ID,
				TemplateID:   "openai-compatible:gpt-image-2.6-flare",
				Enabled:      &yes,
			},
		)
		requireOrchestration(t, err)
		listFixtureModel(t, f, published.ID)
		catalog, err := s.Models.Public(ctx)
		requireOrchestration(t, err)
		selection := MediaSelection{ID: published.ID, ImageParameters: &ImageParameters{Background: "opaque"}}
		for _, model := range catalog {
			if model.ID == published.ID {
				selection.Revision = model.Revision
			}
		}
		proposeSelectedImage(
			t,
			f,
			selection,
			"existing node",
			map[string]any{"size": "1024x1536", "quality": "medium", "background": "transparent"},
			map[string]any{"background": "opaque"},
			map[string]any{"background": "transparent", "size": "1024x1536"},
		)
		selection.ImageParameters.Background = "transparent"
		proposeSelectedImage(t, f, selection, "new node", nil, map[string]any{"ratio": "3:2"},
			map[string]any{"background": "opaque", "size": "1536x1024"})
		t.Run("mixed ratio batch", func(t *testing.T) {
			selection.ImageParameters = nil
			testImageSizeBatch(t, f, selection, func(taskID string) any {
				sent = nil
				worker := generation.Worker{Service: s.Media}
				_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: taskID}})
				return sent["size"]
			})
		})
	})
}

func proposeSelectedImage(t *testing.T, f *orchestrationFixture, selected MediaSelection,
	mode string, nodeParams, toolParams, want map[string]any) (MediaRequest, *CanvasSubmission) {
	t.Helper()
	s, ctx := f.s, f.ctx
	selections := []MediaSelection{selected}
	options := MediaOptions{PermissionMode: "manual", ImageModels: &selections}
	nodeID, canvasID, pageID := "", id(), id()
	var access canvas.Access
	if mode != "standalone" {
		created, err := s.Media.Canvases.Create(ctx, f.user, canvasID, "Image parameters fixture")
		requireOrchestration(t, err)
		lease, err := s.Media.Canvases.Claim(ctx, f.user, canvasID, canvas.LeaseInput{SessionID: pageID})
		requireOrchestration(t, err)
		access = canvas.Access{SessionID: pageID, Generation: lease.Generation}
		options.Context = &canvas.AgentContext{CanvasID: canvasID}
		if mode == "existing node" {
			nodeID = id()
			batch := canvas.EmptyBatch(id(), created.Revision)
			batch.Access = access
			batch.Nodes.Create = []canvas.Node{{ID: nodeID, Type: "image", Name: "Existing image", SchemaVersion: 1,
				Size: canvas.Size{Width: 480, Height: 480}, Data: canvas.Data{Generation: &canvas.Generation{
					ModelID: selected.ID, TemplateRevision: selected.Revision,
					Parameters: nodeParams, Drafts: map[string]map[string]any{},
				}}}}
			_, err = s.Media.Canvases.Save(ctx, f.user, canvasID, batch)
			requireOrchestration(t, err)
		}
	}
	run, err := s.Accept(ctx, f.user, Input{RequestID: id(), ModelID: f.model.ID,
		ModelRevision: "chat-v1:1", Text: "生成图片", MediaOptions: &options})
	requireOrchestration(t, err)
	// Reload to exercise the frozen selection, not the caller's in-memory options.
	requireOrchestration(t, s.DB.ORM.First(&run, "id=?", run.ID).Error)
	step := Step{RunID: run.ID, Attempt: 1, MaxAttempts: 1, Kind: "tool", CallID: id(),
		Name: "ogc_create_media", Status: "sending", Outcome: "pending", InputHash: "fixture"}
	requireOrchestration(t, s.DB.ORM.Create(&step).Error)
	var request MediaRequest
	requireOrchestration(t, s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		value, code, err := s.proposeMedia(tx, &run, &step, raw(map[string]any{
			"kind": "image", "prompt": "产品主视觉", "nodeId": nodeID,
			"parameters": toolParams,
		}), nil)
		if code != "" {
			t.Fatal(code)
		}
		if err == nil {
			request = value.(MediaRequest)
		}
		return err
	}))
	requireOrchestration(t, s.DB.ORM.First(&request, "id=?", request.ID).Error)
	for key, value := range want {
		if request.Parameters[key] != value {
			t.Fatal("persisted request lost selected parameters", request.Parameters)
		}
	}
	if request.GenerationTaskID != nil {
		t.Fatal("manual proposal bypassed approval")
	}
	if mode == "standalone" {
		return request, nil
	}
	var op CanvasOperation
	requireOrchestration(t, s.DB.ORM.First(&op, "id=?", *request.CanvasOperationID).Error)
	op.Batch.Access = access
	saved, err := s.Media.Canvases.Save(ctx, f.user, canvasID, op.Batch)
	requireOrchestration(t, err)
	_, err = s.DecideCanvasOperation(ctx, f.user, op.ID, "applied", "")
	requireOrchestration(t, err)
	doc, err := s.Media.Canvases.Get(ctx, f.user, canvasID)
	requireOrchestration(t, err)
	if len(doc.Nodes) != 1 || doc.Nodes[0].Data.Generation == nil {
		t.Fatal("missing saved generation node")
	}
	for key, value := range want {
		if doc.Nodes[0].Data.Generation.Parameters[key] != value {
			t.Fatal("saved node lost selected parameters", doc.Nodes)
		}
	}
	return request, &CanvasSubmission{Revision: request.Revision, CanvasRevision: saved.Canvas.Revision,
		SessionID: access.SessionID, LeaseGeneration: access.Generation}
}

func testImageSizeBatch(t *testing.T, f *orchestrationFixture, selected MediaSelection, dispatch func(string) any) {
	t.Helper()
	s, ctx := f.s, f.ctx
	canvasID, pageID := id(), id()
	_, err := s.Media.Canvases.Create(ctx, f.user, canvasID, "Mixed image ratios")
	requireOrchestration(t, err)
	lease, err := s.Media.Canvases.Claim(ctx, f.user, canvasID, canvas.LeaseInput{SessionID: pageID})
	requireOrchestration(t, err)
	options := MediaOptions{PermissionMode: "manual", ImageModels: &[]MediaSelection{selected},
		Context: &canvas.AgentContext{CanvasID: canvasID}}
	run, err := s.Accept(ctx, f.user, Input{RequestID: id(), ModelID: f.model.ID,
		ModelRevision: "chat-v1:1", Text: "按各自设计的比例生成角色、道具和场景图", MediaOptions: &options})
	requireOrchestration(t, err)
	db := s.DB.ORM
	// Reproduce a six-image budget on this run only. Leave the platform defaults intact.
	var snap snapshot
	requireOrchestration(t, s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snap))
	if !strings.Contains(executionSystemPrompt(snap, run), "parameters.ratio") {
		t.Fatal("missing per-image sizing instructions")
	}
	snap.Policy.Task.AgentMediaRequests = 6
	sealed, err := s.Models.SealExecution(run.ID, snap)
	requireOrchestration(t, err)
	requireOrchestration(t, db.Model(&run).Updates(map[string]any{
		"status": "running", "encrypted_snapshot": sealed}).Error)
	submit := func(items []map[string]any) json.RawMessage {
		t.Helper()
		call := f.proposal(t, run, "ogc_create_media_batch", map[string]any{"items": items})
		var result json.RawMessage
		requireOrchestration(t, db.Transaction(func(tx *gorm.DB) error {
			var err error
			result, err = s.tool(tx, run.ID, call.CallID, call.Name, call.Arguments)
			return err
		}))
		return result
	}
	plan := []struct{ name, ratio, size string }{
		{"角色三视图", "3:2", "1536x1024"}, {"角色全身", "2:3", "1024x1536"},
		{"角色特写", "3:4", "768x1024"}, {"道具", "1:1", "1024x1024"},
		{"远景", "16:9", "1536x864"}, {"竖屏场景", "9:16", "864x1536"},
	}
	items := make([]map[string]any, len(plan))
	want := map[string]string{}
	for i, p := range plan {
		items[i] = map[string]any{"kind": "image", "modelId": selected.ID, "name": p.name,
			"prompt": p.name, "parameters": map[string]any{"ratio": p.ratio}}
		want[p.name] = p.size
	}
	delete(items[1], "parameters")
	failure := modelMediaToolResult("ogc_create_media_batch", submit(items))
	if !strings.Contains(string(failure), "/items/1/parameters") || !strings.Contains(string(failure), "recoveryHint") {
		t.Fatalf("missing item diagnostic: %s", failure)
	}
	for _, table := range []any{&MediaRequest{}, &CanvasOperation{}} {
		var count int64
		requireOrchestration(t, db.Model(table).Where("run_id = ?", run.ID).Count(&count).Error)
		if count != 0 {
			t.Fatalf("incomplete batch left %d %T records", count, table)
		}
	}
	items[1]["parameters"] = map[string]any{"ratio": plan[1].ratio}
	result := submit(items)
	var op CanvasOperation
	if err := db.First(&op, "run_id = ?", run.ID).Error; err != nil {
		t.Fatalf("batch was not prepared: %s (%v)", result, err)
	}
	op.Batch.Access = canvas.Access{SessionID: pageID, Generation: lease.Generation}
	saved, err := s.Media.Canvases.Save(ctx, f.user, canvasID, op.Batch)
	requireOrchestration(t, err)
	_, err = s.DecideCanvasOperation(ctx, f.user, op.ID, "applied", "")
	requireOrchestration(t, err)
	doc, err := s.Media.Canvases.Get(ctx, f.user, canvasID)
	requireOrchestration(t, err)
	if len(doc.Nodes) != len(plan) {
		t.Fatal("incomplete canvas")
	}
	for _, n := range doc.Nodes {
		if n.Data.Generation == nil || n.Data.Generation.Parameters["size"] != want[n.Name] {
			t.Fatalf("wrong canvas size for %q: %+v", n.Name, n.Data.Generation)
		}
	}
	var requests []MediaRequest
	requireOrchestration(t, db.Where("run_id = ?", run.ID).Find(&requests).Error)
	if len(requests) != len(plan) {
		t.Fatal("incomplete batch")
	}
	decision := MediaBatchDecision{Approve: true, Canvas: &CanvasSubmission{CanvasRevision: saved.Canvas.Revision,
		SessionID: pageID, LeaseGeneration: lease.Generation}}
	for _, r := range requests {
		if r.Parameters["size"] != want[r.Prompt] || r.GenerationTaskID != nil {
			t.Fatal("invalid proposal", r.Parameters)
		}
		decision.Requests = append(decision.Requests, MediaBatchItem{ID: r.ID, Revision: r.Revision})
	}
	approved, err := s.DecideMediaBatch(ctx, f.user, requests[0].ID, decision)
	requireOrchestration(t, err)
	if len(approved) != len(plan) {
		t.Fatal("incomplete submission")
	}
	for _, r := range approved {
		if r.GenerationTaskID == nil {
			t.Fatal("missing generation task")
		}
		if got := dispatch(*r.GenerationTaskID); got != want[r.Prompt] {
			t.Fatalf("provider received %v for %s, want %s", got, r.Prompt, want[r.Prompt])
		}
	}
}
