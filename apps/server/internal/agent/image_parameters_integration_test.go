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
	"openmera.local/server/internal/apimart"
	"openmera.local/server/internal/canvas"
	"openmera.local/server/internal/generation"
	"openmera.local/server/internal/jobs"
	"openmera.local/server/internal/models"
	"openmera.local/server/internal/storage"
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
	t.Run("node owns background", func(t *testing.T) {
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
			map[string]any{"size": "1024x1024", "quality": "medium", "background": "transparent"},
			map[string]any{"background": "opaque"},
			map[string]any{"background": "transparent"},
		)
		selection.ImageParameters.Background = "transparent"
		proposeSelectedImage(t, f, selection, "new node", nil, map[string]any{}, map[string]any{"background": "opaque"})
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
		Name: "generate_media", Status: "sending", Outcome: "pending", InputHash: "fixture"}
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
