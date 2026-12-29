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
	"reflect"
	"strings"
	"testing"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/skillruntime"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestSkillMigrationPersistence(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx := context.Background()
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
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{19}, 32)))
	must(err)
	yes := true
	conn,
		err := ms.SaveConnection(ctx,
		"",
		models.ConnectionInput{Name: "Skill runtime fixture",
			Provider: "apimart",
			BaseURL:  "https://api.apimart.ai/v1",
			APIKey:   "fixture",
			Enabled:  &yes})
	must(err)
	_,
		err = ms.SaveModel(ctx,
		"",
		models.ModelInput{ConnectionID: conn.ID,
			TemplateID: "apimart:gpt-4o-mini-tts",
			Enabled:    &yes})
	must(err)
	catalog, err := ms.Public(ctx)
	must(err)
	var audio models.PublicModel
	for _, model := range catalog {
		if model.Kind == "audio" && model.AudioMode == "tts" {
			audio = model
			break
		}
	}
	if audio.ID == "" {
		t.Fatal("no TTS model")
	}
	owner := "skill-runtime-" + id()
	must(db.ORM.Create(&auth.User{ID: owner,
		Email:        owner + "@example.test",
		PasswordHash: "fixture",
		Role:         "user"}).Error)
	defer func() {
		for _, table := range []string{"agent_media_requests", "image_tasks", "agent_events", "agent_artifacts",
			"agent_steps", "agent_messages", "agent_runs", "agent_sessions"} {
			query := db.ORM.Table(table)
			if table == "agent_events" || table == "agent_artifacts" ||
				table == "agent_steps" || table == "agent_messages" {
				query = query.Where("run_id IN (SELECT id FROM agent_runs WHERE user_id=?)", owner)
			} else {
				query = query.Where("user_id=?", owner)
			}
			if err := query.Delete(map[string]any{}).Error; err != nil {
				t.Error(err)
			}
		}
		db.ORM.Exec("DELETE FROM audio_voices WHERE connection_id=?", conn.ID)
		db.ORM.Exec("DELETE FROM published_models WHERE connection_id=?", conn.ID)
		db.ORM.Exec("DELETE FROM provider_connections WHERE id=?", conn.ID)
	}()
	store, err := storage.NewLocal(t.TempDir())
	must(err)
	media := generation.New(db, ms, nil, store)
	queue, err := jobs.New(db, slog.New(slog.NewTextHandler(io.Discard, nil)), media.Register)
	must(err)
	media.Queue = queue
	s := &Service{DB: db,
		Models: ms,
		Media:  media,
		SkillSandbox: skillruntime.Sandbox{Docker: "docker",
			Image: "opengencanvas-skill-runtime:web-v2"}}
	selected := skills.Catalog()[0]
	definition, err := skills.Resolve(selected.ID, selected.Revision)
	must(err)
	session := Session{ID: id(), UserID: owner, ModelID: audio.ID}
	must(db.ORM.Create(&session).Error)
	snap := snapshot{SkillID: selected.ID,
		SkillRevision:   selected.Revision,
		Instructions:    definition.Instructions,
		RuntimeRevision: runtimeRevision}
	must(db.ORM.Transaction(func(tx *gorm.DB) error { return freezeSkillPackage(tx, &snap, definition.Archive) }))
	if len(snap.SkillArchive) > 0 || snap.SkillPackageDigest == "" {
		t.Fatal("package not deduplicated")
	}
	r := Run{ID: id(),
		SessionID:         session.ID,
		UserID:            owner,
		ModelID:           audio.ID,
		ConnectionID:      conn.ID,
		RequestID:         id(),
		InputHash:         "fixture",
		Turn:              1,
		ModelRevision:     audio.Revision,
		Status:            "running",
		Phase:             "tool",
		AgentID:           "main",
		RecoveryAction:    "none",
		WorkerMaxAttempts: 1,
		SkillID:           selected.ID}
	r.RootRunID = r.ID
	audioModels := []MediaSelection{{ID: audio.ID, Revision: audio.Revision}}
	r.MediaOptions = MediaOptions{PermissionMode: "manual", AudioModels: &audioModels}
	r.EncryptedSnapshot, err = ms.SealExecution(r.ID, snap)
	must(err)
	must(db.ORM.Create(&r).Error)
	must(s.message(db.ORM, r.ID, "user", raw(map[string]any{"text": "创作测试", "parts": []PromptPart{}}),
		map[string]any{"text": "创作测试"}))
	call := func(name, callID string, args any) (json.RawMessage, error) {
		message := assistantMessage{Role: "assistant",
			StopReason: "toolUse",
			Content: []block{{Type: "toolCall",
				ID:        callID,
				Name:      name,
				Arguments: raw(args)}}}
		must(s.message(db.ORM, r.ID, "assistant", raw(message), message))
		return s.runtimeTool(ctx, r.ID, rpc{Name: name, CallID: callID, Arguments: raw(args)})
	}
	saveArgs := map[string]any{"path": "templates/title.html", "content": "<h1>中文标题</h1>"}
	first, err := call("save_session_file", "save", saveArgs)
	must(err)
	second, err := s.runtimeTool(ctx, r.ID, rpc{Name: "save_session_file", CallID: "save", Arguments: raw(saveArgs)})
	must(err)
	var firstJSON, secondJSON any
	must(json.Unmarshal(first, &firstJSON))
	must(json.Unmarshal(second, &secondJSON))
	if !reflect.DeepEqual(firstJSON, secondJSON) {
		t.Fatal("file retry changed receipt")
	}
	var outputs []skillOutput
	must(db.ORM.Where("run_id=?", r.ID).Find(&outputs).Error)
	if len(outputs) != 1 {
		t.Fatal("duplicate files", len(outputs))
	}
	_, body, err := s.SkillOutput(ctx, owner, outputs[0].ID)
	must(err)
	if string(body) != saveArgs["content"] {
		t.Fatal("file content changed")
	}
	if _, _, err = s.SkillOutput(ctx, "different-owner", outputs[0].ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("cross-account output read", err)
	}
	if _, err = s.SkillResource(ctx, "different-owner", r.ID, "SKILL.md"); !errors.Is(err, ErrNotFound) {
		t.Fatal("cross-account package read", err)
	}
	if _,
		err = s.skillRuntimeInput(ctx,
		Run{UserID: owner,
			SessionID: id()},
		skillInputRef{OutputID: outputs[0].ID}); err == nil {
		t.Fatal("cross-session input read")
	}
	if os.Getenv("TEST_SKILL_RUNTIME") == "1" {
		_,
			err = call("execute_skill_script",
			"script",
			map[string]any{"language": "python",
				"source": "from pathlib import Path\nPath('out/result.txt').write_text('rendered')"})
		must(err)
		var count int64
		must(db.ORM.Model(&skillOutput{}).Where("run_id=?", r.ID).Count(&count).Error)
		if count != 2 {
			t.Fatal("runtime output not persisted", count)
		}
		verifySkillOutputReads(t, s, r, call)
	}
	// Audio is proposed without billing; only an explicit approval creates its queue job.
	step := Step{RunID: r.ID, Attempt: 1, MaxAttempts: 1,
		Kind:      "tool",
		CallID:    "audio",
		Name:      "ogc_create_media",
		Status:    "sending",
		Outcome:   "pending",
		InputHash: "fixture"}
	must(db.ORM.Create(&step).Error)
	var req MediaRequest
	must(db.ORM.Transaction(func(tx *gorm.DB) error {
		current, err := lockRun(tx, r.ID)
		if err != nil {
			return err
		}
		value,
			code,
			err := s.proposeMedia(tx,
			&current,
			&step,
			raw(map[string]any{"kind": "audio",
				"modelId": audio.ID,
				"prompt":  "你好，世界"}),
			nil)
		if code != "" {
			t.Fatal(code)
		}
		if err != nil {
			return err
		}
		req = value.(MediaRequest)
		return nil
	}))
	if req.Status != "pending" || req.GenerationTaskID != nil || req.AudioMode != "tts" {
		t.Fatal("audio skipped approval")
	}
	approved, err := s.DecideMedia(ctx, owner, req.ID, MediaDecision{Revision: req.Revision, Approve: true})
	must(err)
	repeated, err := s.DecideMedia(ctx, owner, req.ID, MediaDecision{Revision: req.Revision, Approve: true})
	must(err)
	if approved.GenerationTaskID == nil ||
		repeated.GenerationTaskID == nil ||
		*approved.GenerationTaskID != *repeated.GenerationTaskID {
		t.Fatal("audio approval not idempotent")
	}
	var task generation.Task
	must(db.ORM.First(&task, "id=?", *approved.GenerationTaskID).Error)
	if task.Kind != "audio" || task.AudioMode != "tts" {
		t.Fatal("audio adapter lost mode")
	}
}
