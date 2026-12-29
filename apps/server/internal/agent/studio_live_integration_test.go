package agent

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
)

func TestStudioLiveReadContinuation(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	db, e := database.Open(ctx, dsn)
	must(e)
	defer db.Close()
	must(database.Migrate(ctx, db))
	ms, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	must(e)
	enabled := true
	connection, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Live scene fixture", Provider: "openai-compatible", BaseURL: "https://fixture.example.com/v1", APIKey: "fixture", Enabled: &enabled})
	must(e)
	window, output := 128000, 8192
	upstream := "fixture"
	config := models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, e := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Live scene fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	must(e)
	s, e := New(db, ms, "node", "", "")
	must(e)
	s.Studios = &studio.Service{DB: db.ORM}
	s.Queue, e = jobs.NewWithQueues(db, slog.New(slog.NewTextHandler(io.Discard, nil)), jobs.Registration{Queue: "agents", Register: s.Register, MaxWorkers: 1})
	must(e)
	// Do not start workers: verify durable continuation rows without any provider request.
	owner, other := "live-owner-"+id(), "live-other-"+id()
	for _, user := range []string{owner, other} {
		must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: "fixture", Role: "user"}).Error)
	}
	for _, mode := range []string{"roundtrip", "cancel", "replaced_base"} {
		t.Run(mode, func(t *testing.T) {
			project, e := s.Studios.Create(ctx, owner, id(), "Live")
			must(e)
			session := Session{ID: id(), UserID: owner, ModelID: model.ID, StudioProjectID: &project.ID}
			must(db.ORM.Create(&session).Error)
			snap := snapshot{Config: config, Studio: &studioSnapshot{LiveScene: true, ProjectID: project.ID, Document: studio.EmptyDocument()}}
			r := Run{ID: id(), SessionID: session.ID, UserID: owner, ModelID: model.ID, ConnectionID: connection.ID, RequestID: id(), InputHash: "fixture", Turn: 1, ModelRevision: "fixture", Status: "running", Phase: "tool", AgentID: "main", RecoveryAction: "none", WorkerMaxAttempts: 1}
			r.RootRunID = r.ID
			r.EncryptedSnapshot, e = ms.SealExecution(r.ID, snap)
			must(e)
			must(db.ORM.Create(&r).Error)
			message := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{{Type: "toolCall", ID: "read", Name: "studio_read_scene", Arguments: raw(map[string]any{})}}}
			must(s.message(db.ORM, r.ID, "assistant", raw(message), message))
			must(db.ORM.Transaction(func(tx *gorm.DB) error {
				_, e := s.tool(tx, r.ID, "read", "studio_read_scene", raw(map[string]any{}))
				if !errors.Is(e, errPaused) {
					t.Fatalf("expected durable wait, got %v", e)
				}
				return nil
			}))
			var step Step
			must(db.ORM.Where("run_id=? AND name='studio_read_scene'", r.ID).First(&step).Error)
			must(db.ORM.First(&r, "id=?", r.ID).Error)
			if r.Status != "waiting_external" || r.WaitKind != "studio_scene" || step.Status == "completed" {
				t.Fatal("read did not pause durably")
			}
			changed := studio.EmptyDocument()
			changed.Entities = []studio.Entity{{ID: "camera", Kind: "camera", Name: "Camera", Transform: studio.Transform{Position: studio.Vec3{9, 3, 6}, Rotation: studio.Vec3{0, .4, 0}, Scale: studio.Vec3{1, 1, 1}}, Color: "#cccccc", Visible: true, FOV: 55}}
			if mode == "replaced_base" {
				changed.Source = "// replacement"
			}
			_, e = s.Studios.Save(ctx, owner, project.ID, studio.SaveInput{RequestID: id(), BaseRevision: 0, Name: "Live", Document: changed})
			must(e)
			input := StudioSceneResponse{RequestID: id(), SessionID: session.ID, StepID: step.ID, ProjectRevision: 1, Context: StudioEditorContext{SelectedID: "camera", Objects: []StudioEditorObject{}}}
			if e = s.RespondStudioScene(ctx, other, project.ID, r.ID, input); !errors.Is(e, ErrNotFound) {
				t.Fatalf("ownership: %v", e)
			}
			wrong := input
			wrong.SessionID = id()
			if e = s.RespondStudioScene(ctx, owner, project.ID, r.ID, wrong); !errors.Is(e, ErrNotFound) {
				t.Fatalf("session binding: %v", e)
			}
			if mode == "cancel" {
				_, e = s.Stop(ctx, owner, r.ID)
				must(e)
				if e = s.RespondStudioScene(ctx, owner, project.ID, r.ID, input); !errors.Is(e, ErrConflict) {
					t.Fatalf("late cancelled response: %v", e)
				}
				return
			}
			if mode == "replaced_base" {
				must(s.RespondStudioScene(ctx, owner, project.ID, r.ID, input))
				must(db.ORM.First(&r, "id=?", r.ID).Error)
				if r.Status != "failed" || r.ErrorCode != "studio_revision_changed" {
					t.Fatal("replacement did not end the incompatible run")
				}
				return
			}
			queue := s.Queue
			s.Queue = nil
			if e = s.RespondStudioScene(ctx, owner, project.ID, r.ID, input); !errors.Is(e, ErrUnavailable) {
				t.Fatalf("queue failure: %v", e)
			}
			must(db.ORM.First(&step, step.ID).Error)
			if step.Status == "completed" {
				t.Fatal("read receipt committed without continuation")
			}
			s.Queue = queue
			// A camera save racing with the response must not fail the read.
			changed.Entities[0].Rotation = studio.Vec3{0, .8, 0}
			_, e = s.Studios.Save(ctx, owner, project.ID, studio.SaveInput{RequestID: id(), BaseRevision: 1, Name: "Live", Document: changed})
			must(e)
			must(s.RespondStudioScene(ctx, owner, project.ID, r.ID, input))
			must(s.RespondStudioScene(ctx, owner, project.ID, r.ID, input))
			wrong = input
			wrong.Context.Time = 2
			if e = s.RespondStudioScene(ctx, owner, project.ID, r.ID, wrong); !errors.Is(e, ErrConflict) {
				t.Fatalf("changed duplicate: %v", e)
			}
			must(db.ORM.First(&r, "id=?", r.ID).Error)
			if r.Status != "queued" || r.ExecutionGeneration != 1 {
				t.Fatal("not resumed exactly once")
			}
			baseline, readID, revision, e := studioReadBaseline(db.ORM, r.ID, snap.Studio)
			must(e)
			if revision != 2 || readID != step.ID || baseline.Entities[0].Rotation[1] != .8 {
				t.Fatal("read used the frozen acceptance scene")
			}
			proposal, e := patchStudioDocument(baseline, `{"operations":[{"collection":"entities","action":"upsert","id":"camera","changes":{"fov":70}}]}`)
			must(e)
			if proposal.Entities[0].FOV != 70 || proposal.Entities[0].Position[0] != 9 || proposal.Entities[0].Rotation[1] != .8 {
				t.Fatal("local patch lost camera edits")
			}
			if _, e = patchStudioDocument(baseline, `{"operations":[{"collection":"entities","action":"upsert","id":"camera","changes":{"injectedField":true}}]}`); e == nil {
				t.Fatal("unknown patch field accepted")
			}
			var count int64
			must(db.ORM.Table("river_job").Where("args->>'runId'=? AND args->>'generation'='1'", r.ID).Count(&count).Error)
			if count != 1 {
				t.Fatalf("continuation count %d", count)
			}
			var unchanged studio.Project
			must(db.ORM.First(&unchanged, "id=?", project.ID).Error)
			var persisted studio.Document
			must(json.Unmarshal(unchanged.Document, &persisted))
			if persisted.Entities[0].FOV != 55 {
				t.Fatal("prepared patch mutated project")
			}
			// Exercise the actual product tool and normal save path with a compiled
			// previs rail. No provider call or sandbox is needed for a camera edit.
			must(db.ORM.Model(&Run{}).Where("id=?", r.ID).Update("status", "running").Error)
			plan := `{"shots":[{"id":"opening","cameraId":"camera","name":"推进","motion":"dolly","position":[9,3,6],"lookAt":[0,1,0],"distance":3,"start":0,"duration":8}]}`
			args := raw(map[string]any{"baseRevision": revision, "cameraPlanJson": plan})
			message = assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{{Type: "toolCall", ID: "previs", Name: "studio_edit_scene", Arguments: args}}}
			must(s.message(db.ORM, r.ID, "assistant", raw(message), message))
			var result json.RawMessage
			must(db.ORM.Transaction(func(tx *gorm.DB) error {
				var err error
				result, err = s.tool(tx, r.ID, "previs", "studio_edit_scene", args)
				return err
			}))
			var receipt struct {
				IsError bool `json:"isError"`
				Details struct {
					Document   studio.Document `json:"document"`
					ReadStepID int64           `json:"readStepId"`
				} `json:"details"`
			}
			must(json.Unmarshal(result, &receipt))
			if receipt.IsError || receipt.Details.ReadStepID != readID || len(receipt.Details.Document.Paths) != 1 || receipt.Details.Document.Entities[0].FOV != 55 {
				t.Fatalf("invalid previs receipt: %s", result)
			}
			must(db.ORM.First(&unchanged, "id=?", project.ID).Error)
			if unchanged.Revision != revision || !bytes.Equal(unchanged.Document, raw(persisted)) {
				// JSONB key order differs from marshaled Go fields; compare documents.
				var actual studio.Document
				must(json.Unmarshal(unchanged.Document, &actual))
				if unchanged.Revision != revision || string(raw(actual)) != string(raw(persisted)) {
					t.Fatal("camera tool saved before the editor applied its proposal")
				}
			}
			save := studio.SaveInput{RequestID: id(), BaseRevision: revision, Name: "Live", Document: receipt.Details.Document}
			if _, err := s.Studios.Save(ctx, other, project.ID, save); !errors.Is(err, studio.ErrNotFound) {
				t.Fatalf("previs ownership: %v", err)
			}
			saved, err := s.Studios.Save(ctx, owner, project.ID, save)
			must(err)
			repeated, err := s.Studios.Save(ctx, owner, project.ID, save)
			must(err)
			if saved.Revision != revision+1 || repeated.Revision != saved.Revision {
				t.Fatal("previs save was not idempotent")
			}
			save.RequestID = id()
			if _, err := s.Studios.Save(ctx, owner, project.ID, save); !errors.Is(err, studio.ErrConflict) {
				t.Fatalf("previs stale save: %v", err)
			}
		})
	}
}
