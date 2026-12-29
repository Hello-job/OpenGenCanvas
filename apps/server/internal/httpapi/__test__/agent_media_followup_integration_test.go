package httpapitest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

func exerciseMediaFollowup(t *testing.T, ctx context.Context, s *agent.Service, c *canvas.Service, chat string, model *agent.MediaSelection, mode string) {
	t.Helper()
	base := map[string]int{"redo": 0, "revise": 100, "retry": 200}[mode]
	uid := func(n int) string { return fmt.Sprintf("a8f20000-0000-4000-8000-%012d", n+base) }
	var source agent.MediaRequest
	if err := s.DB.ORM.Where("prompt = ?", "并发批量验收 manual 1").First(&source).Error; err != nil {
		t.Fatal(err)
	}
	session, _, err := s.Session(ctx, source.UserID, source.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	input := agent.Input{RequestID: uid(1), SessionID: source.SessionID, ExpectedRevision: session.Revision, ModelID: chat, ModelRevision: "chat-v1:1", Text: "只重新生成第二张", MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Image: model, Context: &canvas.AgentContext{CanvasID: *source.CanvasID}, Followup: &agent.MediaFollowup{RequestID: source.ID, Mode: mode}}}
	// Invalid ownership, session, status and unknown outcomes reject before enqueue.
	if _, err := s.Accept(ctx, "media-other-user", input); !errors.Is(err, agent.ErrNotFound) {
		t.Fatalf("ownership: %v", err)
	}
	wrong := input
	wrong.SessionID = ""
	wrong.ExpectedRevision = 0
	if _, err := s.Accept(ctx, source.UserID, wrong); !errors.Is(err, agent.ErrNotFound) {
		t.Fatalf("cross session: %v", err)
	}
	for _, status := range []string{"uncertain", "processing", "saving"} {
		if err := s.DB.ORM.Table("image_tasks").Where("id = ?", *source.GenerationTaskID).Update("status", status).Error; err != nil {
			t.Fatal(err)
		}
		if _, err := s.Accept(ctx, source.UserID, input); !errors.Is(err, agent.ErrConflict) {
			t.Fatalf("%s accepted for followup: %v", status, err)
		}
	}
	status := "succeeded"
	if mode == "retry" {
		status = "failed"
	}
	if err := s.DB.ORM.Table("image_tasks").Where("id = ?", *source.GenerationTaskID).Update("status", status).Error; err != nil {
		t.Fatal(err)
	}
	defer s.DB.ORM.Table("image_tasks").Where("id = ?", *source.GenerationTaskID).Update("status", "succeeded")
	input.MediaOptions.Followup.Mode = "retry"
	if mode == "retry" {
		input.MediaOptions.Followup.Mode = "redo"
	}
	if _, err := s.Accept(ctx, source.UserID, input); !errors.Is(err, agent.ErrConflict) {
		t.Fatalf("wrong mode for source state: %v", err)
	}
	input.MediaOptions.Followup.Mode = mode
	original, err := c.Get(ctx, source.UserID, *source.CanvasID)
	if err != nil {
		t.Fatal(err)
	}
	lease, err := c.Claim(ctx, source.UserID, *source.CanvasID, canvas.LeaseInput{SessionID: uid(2), Takeover: true})
	if err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	s.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		stage := int(calls.Add(1)) - 1
		names := []string{
			"ogc_read_canvas", "ogc_create_media_batch", "ogc_propose_edits", "ogc_create_media", "ogc_create_media",
		}
		item := map[string]any{"kind": "image", "modelId": model.ID, "prompt": "模型试图改变原提示词", "parameters": map[string]any{"unexpected": "value"}}
		args := []any{map[string]any{}, map[string]any{"items": []any{item, item}}, map[string]any{"revision": original.Canvas.Revision, "operations": []any{map[string]any{"type": "add_node", "nodeType": "text", "content": "不应创建"}}}, item, item}
		delta, finish := map[string]any{"content": "仅第二张完成。"}, "stop"
		if stage < len(names) {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("local_%d", stage), "type": "function", "function": map[string]any{"name": names[stage], "arguments": mustJSON(args[stage])}}}}
			finish = "tool_calls"
		}
		body := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	run, err := s.Accept(ctx, source.UserID, input)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := s.Accept(ctx, source.UserID, input)
	if err != nil || replay.ID != run.ID {
		t.Fatal("acceptance replay duplicated", err)
	}
	changed := input
	changedMode := "revise"
	if mode == "revise" {
		changedMode = "redo"
	}
	changed.MediaOptions = &agent.MediaOptions{PermissionMode: "manual", Image: model, Context: input.MediaOptions.Context, Followup: &agent.MediaFollowup{RequestID: source.ID, Mode: changedMode}}
	if _, err := s.Accept(ctx, source.UserID, changed); !errors.Is(err, agent.ErrConflict) {
		t.Fatal("same id changed operation accepted", err)
	}
	saved, submitted := false, false
	deadline := time.Now().Add(35 * time.Second)
	for time.Now().Before(deadline) {
		detail, err := s.Run(ctx, source.UserID, run.ID, false)
		if err != nil {
			t.Fatal(err)
		}
		ops, err := s.CanvasOperations(ctx, source.UserID, *source.CanvasID, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, op := range ops {
			if op.RunID == run.ID && op.Status == "pending" {
				if len(op.Batch.Nodes.Create) != 1 || len(op.Batch.Nodes.Update) != 0 || len(op.Batch.Nodes.Delete) != 0 {
					t.Fatal("scope widened")
				}
				batch := op.Batch
				batch.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
				if _, err := c.Save(ctx, source.UserID, *source.CanvasID, batch); err != nil {
					t.Fatal(err)
				}
				if _, err := s.DecideCanvasOperation(ctx, source.UserID, op.ID, "applied", ""); err != nil {
					t.Fatal(err)
				}
			}
		}
		all, err := s.MediaRequests(ctx, source.UserID, source.SessionID)
		if err != nil {
			t.Fatal(err)
		}
		rows := []agent.MediaRequest{}
		for _, r := range all {
			if r.RunID == run.ID {
				rows = append(rows, r)
			}
		}
		if len(rows) > 1 {
			t.Fatal("more than one output")
		}
		if len(rows) == 1 {
			row := rows[0]
			expectedPrompt := source.Prompt
			if mode == "revise" {
				expectedPrompt = "模型试图改变原提示词"
			}
			if row.Prompt != expectedPrompt || row.ModelID != source.ModelID || mustJSON(row.Parameters) != mustJSON(source.Parameters) || mustJSON(row.InputAssetIDs) != mustJSON(source.InputAssetIDs) {
				t.Fatal("original inputs not preserved")
			}
			if row.Status == "pending" && detail.Run.Status == "waiting_approval" && !submitted {
				doc, _ := c.Get(ctx, source.UserID, *source.CanvasID)
				request := agent.CanvasSubmission{Revision: row.Revision, CanvasRevision: doc.Canvas.Revision, SessionID: uid(2), LeaseGeneration: lease.Generation}
				accepted, err := s.SubmitCanvasMedia(ctx, source.UserID, row.ID, request)
				if err != nil {
					t.Fatal(err)
				}
				replay, err := s.SubmitCanvasMedia(ctx, source.UserID, row.ID, request)
				if err != nil || replay.GenerationTaskID == nil || *replay.GenerationTaskID != *accepted.GenerationTaskID {
					t.Fatal("generation replay duplicated", err)
				}
				submitted = true
			}
			if submitted && row.Generation != nil && row.Generation.Status == "succeeded" && !saved {
				doc, _ := c.Get(ctx, source.UserID, *source.CanvasID)
				batch := canvas.EmptyBatch(uid(3), doc.Canvas.Revision)
				batch.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
				for _, n := range doc.Nodes {
					if n.ID == *row.CanvasNodeID {
						data := n.Data
						data.AssetID = row.Generation.Result.ID
						batch.Nodes.Update = append(batch.Nodes.Update, canvas.NodeUpdate{ID: n.ID, Changes: canvas.NodeChanges{Data: &data}})
					}
				}
				if _, err := c.Save(ctx, source.UserID, *source.CanvasID, batch); err != nil {
					t.Fatal(err)
				}
				saved = true
			}
		}
		if detail.Run.Status == "succeeded" {
			if !saved || !submitted || len(rows) != 1 {
				t.Fatal("incomplete local lifecycle")
			}
			codes := map[string]int{}
			focused := false
			for _, step := range detail.Steps {
				codes[step.ErrorCode]++
				if step.Name == "ogc_read_canvas" {
					var result struct {
						Details struct {
							ReadMode string
							Nodes    []any
						}
					}
					_ = json.Unmarshal(step.Result, &result)
					focused = result.Details.ReadMode == "focus" && len(result.Details.Nodes) == 1
				}
			}
			if !focused || codes["media_followup_limit"] != 2 || codes["media_followup_scope"] != 1 {
				t.Fatalf("scope enforcement missing: %v focus=%v", codes, focused)
			}
			doc, _ := c.Get(ctx, source.UserID, *source.CanvasID)
			if len(doc.Nodes) != len(original.Nodes)+1 {
				t.Fatal("siblings changed")
			}
			for _, old := range original.Nodes {
				found := false
				for _, n := range doc.Nodes {
					if n.ID == old.ID {
						found = true
						if mustJSON(n) != mustJSON(old) {
							t.Fatal("original node changed", n.ID)
						}
					}
				}
				if !found {
					t.Fatal("original removed")
				}
			}
			current, _, err := s.Session(ctx, source.UserID, source.SessionID)
			if err != nil || current.MediaOptions.Followup != nil {
				t.Fatal("scope leaked into next turn", err)
			}
			return
		}
		if detail.Run.Status == "failed" || detail.Run.Status == "blocked" || detail.Run.Status == "uncertain" {
			t.Fatalf("followup failed: %s %s", detail.Run.Status, detail.Run.ErrorCode)
		}
		time.Sleep(30 * time.Millisecond)
	}
	t.Fatal("local followup timed out")
}
