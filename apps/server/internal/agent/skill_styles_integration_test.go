package agent

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
)

type styleTransport func(*http.Request) (*http.Response, error)

func (f styleTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// Uses disposable PostgreSQL, real ownership/storage/queue and generation dispatch.
// The transport captures the final provider payload and returns a definitive rejection; no paid call is made.
func TestSkillStyleGenerationIntegration(t *testing.T) {
	exerciseStyleGeneration(t, "brand-system-builder", "natural-skincare")
}

func listFixtureModel(t *testing.T, f *orchestrationFixture, modelID string) {
	t.Helper()
	db := f.s.DB.ORM
	const actor = "style-fixture-publisher"
	requireOrchestration(t, db.Where("id = ?", actor).FirstOrCreate(&auth.User{
		ID: actor, Email: actor + "@example.test", PasswordHash: "fixture", Role: "admin",
	}).Error)
	pricing := credits.Service{DB: db, Models: f.s.Models}
	def, err := f.s.Models.ChannelDefinition(f.ctx, modelID)
	requireOrchestration(t, err)
	action := "generation"
	if def.Kind == "chat" {
		action = "inference"
	}
	_, err = pricing.ChangeListings(f.ctx, actor, credits.ListingBatch{Items: []credits.ListingChange{{
		ModelID: modelID, ChannelVersion: def.ChannelVersion, ConnectionVersion: def.ConnectionVersion,
		TemplateRevision: def.Revision, Strategy: "manual",
		Rules: []credits.Rule{{Action: action, Unit: "request", Rate: "2000", When: map[string]any{}}},
	}}}, false)
	requireOrchestration(t, err)
}

func exerciseStyleGeneration(t *testing.T, skillID, styleID string) {
	t.Helper()
	f := newOrchestrationFixture(t)
	s, ctx := f.s, f.ctx
	s.RuntimePath = "fixture-not-started"
	yes := true
	conn, err := s.Models.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Style image fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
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
	var selected MediaSelection
	for _, item := range catalog {
		if item.ID == m.ID {
			selected = MediaSelection{ID: item.ID, Revision: item.Revision}
		}
	}
	store, err := storage.NewLocal(t.TempDir())
	requireOrchestration(t, err)
	var sent map[string]any
	transport := styleTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != "POST" || !strings.Contains(req.URL.Path, "images") {
			return nil, errors.New("unexpected fixture request")
		}
		body, e := io.ReadAll(req.Body)
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal(body, &sent); e != nil {
			return nil, e
		}
		return &http.Response{StatusCode: 400, Header: http.Header{},
			Body: io.NopCloser(strings.NewReader(`{"error":"fixture_rejection"}`))}, nil
	})
	client := &apimart.Client{HTTP: &http.Client{Transport: transport}}
	s.Media = generation.New(s.DB, s.Models, client, store)
	s.Media.Canvases = canvas.New(s.DB.ORM)
	s.Queue, err = jobs.NewWithQueues(s.DB, slog.New(slog.NewTextHandler(io.Discard, nil)),
		jobs.Registration{Queue: "agents", Register: s.Register},
		jobs.Registration{Queue: "images", Register: s.Media.Register})
	requireOrchestration(t, err)
	s.Media.Queue = s.Queue
	var skill skills.Skill
	for _, item := range skills.Catalog() {
		if item.ID == skillID {
			skill = item
		}
	}
	input := Input{RequestID: id(), ModelID: f.model.ID, ModelRevision: "chat-v1:1",
		Text: "设计品牌包装", SkillID: skill.ID, SkillRevision: skill.Revision,
		MediaOptions: &MediaOptions{PermissionMode: "manual", Image: &selected, SkillStyleID: styleID}}
	run, err := s.Accept(ctx, f.user, input)
	requireOrchestration(t, err)
	replay, err := s.Accept(ctx, f.user, input)
	requireOrchestration(t, err)
	if replay.ID != run.ID {
		t.Fatal("acceptance retry created another run")
	}
	style, err := s.runSkillStyle(run)
	requireOrchestration(t, err)
	if style == nil || len(style.References) != 2 {
		t.Fatal("style not frozen")
	}
	var session Session
	requireOrchestration(t, s.DB.ORM.First(&session, "id=?", run.SessionID).Error)
	if session.MediaOptions.SkillStyleID != style.ID {
		t.Fatal("selection not persisted")
	}
	var owned []assets.Asset
	requireOrchestration(t, s.DB.ORM.Where("user_id=?", f.user).Find(&owned).Error)
	if len(owned) != 2 {
		t.Fatalf("want two imported references, got %d", len(owned))
	}
	for _, asset := range owned {
		if asset.ScopeID == "" {
			t.Fatal("asset scope missing")
		}
	}
	step := Step{RunID: run.ID, Attempt: 1, MaxAttempts: 1, Kind: "tool",
		CallID: id(), Name: "ogc_create_media", Status: "sending", Outcome: "pending", InputHash: "fixture"}
	requireOrchestration(t, s.DB.ORM.Create(&step).Error)
	var proposal any
	var code string
	requireOrchestration(t, s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		args := raw(map[string]any{"kind": "image", "prompt": "保留我的品牌与产品外形"})
		proposal, code, err = s.proposeMedia(tx, &run, &step, args, nil)
		return err
	}))
	if code != "" {
		t.Fatal(code)
	}
	request := proposal.(MediaRequest)
	if !reflect.DeepEqual(request.InputAssetIDs, styleAssetIDs(style)) {
		t.Fatal("proposal omitted style assets", request.InputAssetIDs)
	}
	var tasks int64
	requireOrchestration(t, s.DB.ORM.Model(&generation.Task{}).Where("user_id=?", f.user).Count(&tasks).Error)
	if tasks != 0 {
		t.Fatal("manual proposal triggered generation")
	}
	approved, err := s.DecideMedia(ctx, f.user, request.ID, MediaDecision{Revision: 1, Approve: true})
	requireOrchestration(t, err)
	if approved.GenerationTaskID == nil {
		t.Fatal("missing queue task")
	}
	worker := generation.Worker{Service: s.Media}
	_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: *approved.GenerationTaskID}})
	images, ok := sent["image_urls"].([]any)
	if !ok || len(images) != 2 {
		t.Fatalf("provider did not receive two actual references: %v", sent)
	}
	for i, value := range images {
		text, ok := value.(string)
		if !ok || !strings.HasPrefix(text, "data:image/") {
			t.Fatal("provider did not receive image pixels")
		}
		data, e := base64.StdEncoding.DecodeString(strings.SplitN(text, ",", 2)[1])
		requireOrchestration(t, e)
		var asset assets.Asset
		requireOrchestration(t, s.DB.ORM.First(&asset, "id=?", style.References[i].AssetID).Error)
		original, e := store.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
		requireOrchestration(t, e)
		if !bytes.Equal(data, original) {
			t.Fatal("wrong reference pixels dispatched")
		}
	}
	if !strings.Contains(sent["prompt"].(string), "Reference roles") {
		t.Fatal("design rules missing from provider request")
	}
	testSkillStyleIsolation(t, f, skill, styleID, selected)
	testStyleCanvasPersistence(t, f, input)
	testCanvasPromptReferencePersistence(t, f, conn.ID, style.References[0].AssetID, selected)
}

func testSkillStyleIsolation(
	t *testing.T,
	f *orchestrationFixture,
	skill skills.Skill,
	styleID string,
	selection MediaSelection,
) {
	t.Helper()
	d, err := skills.Resolve(skill.ID, skill.Revision)
	requireOrchestration(t, err)
	other := "style-other-" + id()
	requireOrchestration(t, f.s.DB.ORM.Create(&auth.User{
		ID: other, Email: other + "@example.test", PasswordHash: "fixture", Role: "user",
	}).Error)
	options := MediaOptions{PermissionMode: "manual", Image: &selection, SkillStyleID: styleID}
	rollback := errors.New("rollback")
	err = f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		_, e := f.s.freezeSelectedStyle(tx, other, d, &options, &resolvedPrompt{}, nil)
		if e != nil {
			return e
		}
		return rollback
	})
	if !errors.Is(err, rollback) {
		t.Fatal(err)
	}
	var count int64
	requireOrchestration(t, f.s.DB.ORM.Model(&assets.Asset{}).Where("user_id=?", other).Count(&count).Error)
	if count != 0 {
		t.Fatal("rolled back acceptance retained assets")
	}
	options.SkillStyleID = "../outside"
	_, err = f.s.freezeSelectedStyle(f.s.DB.ORM, f.user, d, &options, &resolvedPrompt{}, nil)
	if err == nil || err.Error() != "invalid_skill_style" {
		t.Fatal("invalid selection accepted", err)
	}
	options.SkillStyleID = styleID
	options.Image = nil
	_, err = f.s.freezeSelectedStyle(f.s.DB.ORM, f.user, d, &options, &resolvedPrompt{}, nil)
	if err == nil || err.Error() != "skill_style_model_required" {
		t.Fatal("missing reference-capable model accepted", err)
	}
}

func testStyleCanvasPersistence(t *testing.T, f *orchestrationFixture, input Input) {
	t.Helper()
	s, ctx := f.s, f.ctx
	canvases := canvas.New(s.DB.ORM)
	canvasID, pageID := id(), id()
	_, err := canvases.Create(ctx, f.user, canvasID, "Style fixture")
	requireOrchestration(t, err)
	lease, err := canvases.Claim(ctx, f.user, canvasID, canvas.LeaseInput{SessionID: pageID})
	requireOrchestration(t, err)
	input.RequestID = id()
	options := *input.MediaOptions
	options.Context = &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: []string{}}
	input.MediaOptions = &options
	run, err := s.Accept(ctx, f.user, input)
	requireOrchestration(t, err)
	step := Step{RunID: run.ID, Attempt: 1, MaxAttempts: 1, Kind: "tool",
		CallID: id(), Name: "ogc_create_media", Status: "sending", Outcome: "pending", InputHash: "fixture"}
	requireOrchestration(t, s.DB.ORM.Create(&step).Error)
	var request MediaRequest
	requireOrchestration(t, s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		// An explicit empty reference list must not discard the selected style.
		value, code, e := s.proposeMedia(tx, &run, &step,
			raw(map[string]any{"kind": "image", "prompt": "品牌包装", "referenceNodeIds": []string{}}), nil)
		if code != "" {
			t.Fatal(code)
		}
		if e != nil {
			return e
		}
		request = value.(MediaRequest)
		return nil
	}))
	var op CanvasOperation
	requireOrchestration(t, s.DB.ORM.First(&op, "id=?", *request.CanvasOperationID).Error)
	if len(op.Batch.Nodes.Create) != 1 || len(op.Batch.Edges.Create) != 0 {
		t.Fatal("internal references leaked into canvas preparation")
	}
	op.Batch.Access = canvas.Access{SessionID: pageID, Generation: lease.Generation}
	saved, err := canvases.Save(ctx, f.user, canvasID, op.Batch)
	requireOrchestration(t, err)
	_, err = s.DecideCanvasOperation(ctx, f.user, op.ID, "applied", "")
	requireOrchestration(t, err)
	for _, list := range []struct {
		fetch func(context.Context, string, string) ([]MediaRequest, error)
		id    string
	}{{s.CanvasMediaRequests, canvasID}, {s.MediaRequests, run.SessionID}} {
		rows, err := list.fetch(ctx, f.user, list.id)
		requireOrchestration(t, err)
		if len(rows) != 1 || !reflect.DeepEqual(rows[0].StyleReferenceAssetIDs, request.InputAssetIDs) {
			t.Fatal("missing frozen style references for canvas approval")
		}
	}
	// The ordinary canvas entry cannot inject references absent from the saved graph.
	err = s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		_, e := s.Media.CreateAgentCanvasTaskTx(ctx, tx, tx.Statement.ConnPool.(*sql.Tx), f.user, generation.Input{
			RequestID: id(), NodeID: *request.CanvasNodeID, CanvasID: canvasID,
			CanvasRevision: saved.Canvas.Revision, SessionID: pageID, LeaseGeneration: lease.Generation,
			ModelID: request.ModelID, TemplateRevision: request.ModelRevision,
			Prompt: request.Prompt, Parameters: request.Parameters, InputAssetIDs: request.InputAssetIDs,
		}, "image")
		return e
	})
	if !errors.Is(err, canvas.ErrConflict) {
		t.Fatal("ordinary canvas accepted hidden references", err)
	}
	approved, err := s.SubmitCanvasMedia(ctx, f.user, request.ID, CanvasSubmission{
		Revision: request.Revision, CanvasRevision: saved.Canvas.Revision,
		SessionID: pageID, LeaseGeneration: lease.Generation,
	})
	requireOrchestration(t, err)
	if approved.GenerationTaskID == nil || len(approved.InputAssetIDs) != 2 {
		t.Fatal("canvas generation lost style references")
	}
	task, err := s.Media.Get(ctx, f.user, *approved.GenerationTaskID)
	requireOrchestration(t, err)
	if !reflect.DeepEqual(task.InputAssetIDs, approved.InputAssetIDs) {
		t.Fatal("hidden references missing from persisted generation task")
	}
	doc, err := canvases.Get(ctx, f.user, canvasID)
	requireOrchestration(t, err)
	if len(doc.Nodes) != 1 || len(doc.Edges) != 0 {
		t.Fatal("internal reference nodes leaked into saved canvas")
	}
	var count int64
	requireOrchestration(t, s.DB.ORM.Model(&assets.Asset{}).Where("user_id=?", f.user).Count(&count).Error)
	if count != 2 {
		t.Fatal("style assets were duplicated for another run")
	}
}
