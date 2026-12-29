package agent

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
)

func TestStudioConflictStopsFrozenRun(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	must(err)
	enabled := true
	connection, err := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Conflict fixture", Provider: "openai-compatible", BaseURL: "https://fixture.example.com/v1", APIKey: "fixture", Enabled: &enabled})
	must(err)
	window, output := 128000, 8192
	upstream := "fixture"
	config := models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Conflict fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	must(err)
	s, err := New(db, ms, "node", "", "")
	must(err)
	s.Studios = &studio.Service{DB: db.ORM}
	// Any attempted upstream request is a failure; no live credentials or sandbox.
	s.Client = &http.Client{Transport: memoryTransport(func(*http.Request) (*http.Response, error) {
		t.Error("conflicted run dispatched an upstream request")
		return nil, errors.New("unexpected upstream request")
	})}
	owner := "studio-conflict-owner"
	must(db.ORM.Create(&auth.User{ID: owner, Email: owner + "@example.test", PasswordHash: "fixture", Role: "user"}).Error)
	for _, tool := range []string{"studio_read_scene", "studio_build_scene", "studio_edit_scene", "dispatch", "camera_edits"} {
		t.Run(tool, func(t *testing.T) {
			project, err := s.Studios.Create(ctx, owner, id(), "Before")
			must(err)
			session := Session{ID: id(), UserID: owner, ModelID: model.ID, StudioProjectID: &project.ID}
			must(db.ORM.Create(&session).Error)
			snap := snapshot{Config: config, BaseURL: "https://fixture.example.com/v1", UpstreamModel: upstream, Studio: &studioSnapshot{ProjectID: project.ID, Revision: 0, Document: studio.EmptyDocument()}}
			r := Run{ID: id(), SessionID: session.ID, UserID: owner, ModelID: model.ID, ConnectionID: connection.ID, RequestID: id(), InputHash: "fixture", Turn: 1, ModelRevision: "fixture", Status: "running", Phase: "tool", AgentID: "main", RecoveryAction: "none", WorkerMaxAttempts: 1}
			r.RootRunID = r.ID
			r.EncryptedSnapshot, err = ms.SealExecution(r.ID, snap)
			must(err)
			must(db.ORM.Create(&r).Error)
			// Advance the revision through the normal save path after acceptance.
			changed := studio.EmptyDocument()
			changed.Source = "// different generated base"
			if tool == "camera_edits" {
				changed.Source = ""
				changed.Entities = []studio.Entity{{ID: "manual-camera", Kind: "camera", Name: "Camera", Transform: studio.Transform{Position: studio.Vec3{9, 3, 6}, Rotation: studio.Vec3{0, .4, 0}, Scale: studio.Vec3{1, 1, 1}}, Color: "#cccccc", Visible: true, FOV: 55}}
			}
			_, err = s.Studios.Save(ctx, owner, project.ID, studio.SaveInput{RequestID: id(), BaseRevision: 0, Name: "Newer edit", Document: changed})
			must(err)
			if tool == "camera_edits" {
				store, err := storage.NewLocal(t.TempDir())
				must(err)
				s.Studios.Storage = store
				s.Studios.Sandbox = studio.Sandbox{Docker: "docker", Image: "opengencanvas-scene-runtime:local"}
				var current studio.Project
				must(db.ORM.First(&current, "id=?", project.ID).Error)
				if !studioBaseUnchanged(current, snap.Studio) {
					t.Fatal("camera edit invalidated generated base")
				}
				call := func(name string, args any) json.RawMessage {
					message := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{{Type: "toolCall", ID: name, Name: name, Arguments: raw(args)}}}
					must(s.message(db.ORM, r.ID, "assistant", raw(message), message))
					var result json.RawMessage
					must(db.ORM.Transaction(func(tx *gorm.DB) error {
						var err error
						result, err = s.tool(tx, r.ID, name, name, raw(args))
						return err
					}))
					var receipt struct {
						IsError bool `json:"isError"`
					}
					must(json.Unmarshal(result, &receipt))
					if receipt.IsError {
						t.Fatalf("camera edits blocked %s: %s", name, result)
					}
					return result
				}
				call("studio_read_scene", map[string]any{})
				call("studio_edit_scene", map[string]any{"baseRevision": 0, "documentJson": string(raw(snap.Studio.Document))})
				result := call("studio_build_scene", map[string]any{"baseRevision": 0, "source": "const scene=new THREE.Scene();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));return {scene,animations:[]}"})
				var receipt struct {
					Details struct {
						Build studio.BuildResult `json:"build"`
					} `json:"details"`
				}
				must(json.Unmarshal(result, &receipt))
				must(db.ORM.First(&current, "id=?", project.ID).Error)
				var merged studio.Document
				must(json.Unmarshal(current.Document, &merged))
				merged.BaseAssetID, merged.Source = receipt.Details.Build.Asset.ID, receipt.Details.Build.Source
				_, err = s.Studios.Save(ctx, owner, project.ID, studio.SaveInput{RequestID: id(), BaseRevision: current.Revision, Name: current.Name, Document: merged})
				must(err)
				must(db.ORM.First(&current, "id=?", project.ID).Error)
				must(json.Unmarshal(current.Document, &merged))
				if current.Revision != 2 || len(merged.Entities) != 1 || merged.Entities[0].Position[0] != 9 || merged.Entities[0].Rotation[1] != .4 || merged.Entities[0].FOV != 55 {
					t.Fatal("camera edits lost on result save")
				}
				must(db.ORM.First(&r, "id=?", r.ID).Error)
				if r.Status != "running" {
					t.Fatal("camera edits ended generation")
				}
				return
			}
			if tool == "dispatch" {
				_, err = s.dispatch(ctx, r.ID, snap, raw(map[string]any{"messages": []any{map[string]string{"role": "user", "content": "Build"}}}))
				if !errors.Is(err, studio.ErrConflict) || safeCode(err) != "studio_revision_changed" {
					t.Fatalf("dispatch should stop before creating a model attempt: %v", err)
				}
				must(db.ORM.Transaction(func(tx *gorm.DB) error { return s.finishTx(tx, &r, safeCode(err)) }))
			} else {
				args := raw(map[string]any{})
				message := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{{Type: "toolCall", ID: "conflict-call", Name: tool, Arguments: args}}}
				must(s.message(db.ORM, r.ID, "assistant", raw(message), message))
				must(db.ORM.Transaction(func(tx *gorm.DB) error {
					_, err := s.tool(tx, r.ID, "conflict-call", tool, args)
					return err
				}))
				var step Step
				must(db.ORM.Where("run_id = ?", r.ID).First(&step).Error)
				var receipt struct {
					Details struct {
						CurrentRevision int64 `json:"currentRevision"`
					} `json:"details"`
				}
				must(json.Unmarshal(step.Result, &receipt))
				if step.Status != "completed" || step.Outcome != "error" || step.ErrorCode != "studio_revision_changed" || receipt.Details.CurrentRevision != 1 {
					t.Fatalf("missing durable conflict receipt: %s", step.Result)
				}
				must(db.ORM.Transaction(func(tx *gorm.DB) error {
					if _, err := lockRun(tx, r.ID); err == nil {
						t.Fatal("conflicted run can continue")
					}
					return nil
				}))
			}
			var finished Run
			must(db.ORM.First(&finished, "id = ?", r.ID).Error)
			if finished.Status != "failed" || finished.ErrorCode != "studio_revision_changed" || finished.RecoveryAction != "new_run" || !bytes.Equal(finished.EncryptedSnapshot, r.EncryptedSnapshot) {
				t.Fatal("run was not stopped with its frozen input preserved")
			}
			var current studio.Project
			must(db.ORM.First(&current, "id = ?", project.ID).Error)
			if current.Revision != 1 || current.Name != "Newer edit" {
				t.Fatal("newer edit overwritten")
			}
			var calls int64
			must(db.ORM.Model(&Step{}).Where("run_id=? AND kind='model'", r.ID).Count(&calls).Error)
			if calls != 0 {
				t.Fatal("model attempt created after conflict")
			}
		})
	}
}
