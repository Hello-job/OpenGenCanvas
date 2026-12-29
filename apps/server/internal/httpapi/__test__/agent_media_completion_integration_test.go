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

// Runs inside the real PostgreSQL/River fixture after its v8 recovery checks.
// Both permissions exercise v9: an admitted job cannot advance the model until
// the asset is archived AND the page has committed the canvas binding.
func exerciseSettledMediaTool(t *testing.T, ctx context.Context, s *agent.Service, c *canvas.Service, modelID string, selection *agent.MediaSelection, canvasID, pageID string, generation int64) {
	t.Helper()
	for index, mode := range []string{"manual", "automatic"} {
		doc, err := c.Get(ctx, "media-test-user", canvasID)
		if err != nil {
			t.Fatal(err)
		}
		requestID := fmt.Sprintf("93f10000-0000-4000-8000-%012d", index+1)
		var calls atomic.Int32
		var advancedWithoutReceipt atomic.Bool
		s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
			stage := calls.Add(1) - 1
			name, args := "ogc_read_canvas", map[string]any{}
			if stage == 1 {
				name, args = "ogc_create_media", map[string]any{
					"kind": "image", "modelId": selection.ID, "prompt": "完成回执验收",
				}
			}
			if stage >= 2 {
				var run agent.Run
				if err := s.DB.ORM.Where("user_id = ? AND request_id = ?", "media-test-user", requestID).First(&run).Error; err != nil {
					return nil, err
				}
				rows, err := s.MediaRequests(ctx, run.UserID, run.SessionID)
				if err != nil || len(rows) != 1 || rows[0].Generation == nil || rows[0].Generation.Status != "succeeded" || rows[0].CanvasResultState != "saved" {
					advancedWithoutReceipt.Store(true)
					return nil, errors.New("model advanced without completion receipt")
				}
			}
			delta, finish := map[string]any{"content": "生成结果已保存。"}, "stop"
			if stage < 3 {
				delta, finish = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("settled_%d", stage), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}, "tool_calls"
			}
			body := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}))
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		})}
		run, err := s.Accept(ctx, "media-test-user", agent.Input{RequestID: requestID, ModelID: modelID, ModelRevision: "chat-v1:1", Text: "完成回执验收", MediaOptions: &agent.MediaOptions{PermissionMode: mode, Image: selection, Context: &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: []string{doc.Nodes[0].ID}}}})
		if err != nil {
			t.Fatal(err)
		}
		observedWait, heldSave, done := false, false, false
		deadline := time.Now().Add(30 * time.Second)
		for time.Now().Before(deadline) {
			detail, err := s.Run(ctx, run.UserID, run.ID, false)
			if err != nil {
				t.Fatal(err)
			}
			if detail.Run.Status == "succeeded" {
				done = true
				for _, step := range detail.Steps {
					var receipt struct {
						Details struct {
							Complete bool `json:"complete"`
						} `json:"details"`
					}
					if step.Name == "ogc_create_media" &&
						(json.Unmarshal(step.Result, &receipt) != nil || !receipt.Details.Complete) {
						t.Fatal("media tool returned an admission receipt")
					}
				}
				break
			}
			if detail.Run.Status == "waiting_approval" || detail.Run.Status == "waiting_external" {
				observedWait = true
				if mode == "automatic" && detail.Run.Status == "waiting_approval" {
					t.Fatal("automatic media incorrectly requested approval")
				}
			}
			ops, _ := s.CanvasOperations(ctx, run.UserID, canvasID, "")
			for _, op := range ops {
				if op.RunID == run.ID && op.Status == "pending" {
					batch := op.Batch
					batch.Access = canvas.Access{SessionID: pageID, Generation: generation}
					if _, err := c.Save(ctx, run.UserID, canvasID, batch); err != nil {
						t.Fatal(err)
					}
					if _, err := s.DecideCanvasOperation(ctx, run.UserID, op.ID, "applied", ""); err != nil {
						t.Fatal(err)
					}
				}
			}
			rows, err := s.MediaRequests(ctx, run.UserID, run.SessionID)
			if err != nil {
				t.Fatal(err)
			}
			for _, media := range rows {
				if media.Status == "pending" && (mode == "automatic" || detail.Run.Status == "waiting_approval") {
					doc, _ := c.Get(ctx, run.UserID, canvasID)
					in := agent.CanvasSubmission{Revision: media.Revision, CanvasRevision: doc.Canvas.Revision, SessionID: pageID, LeaseGeneration: generation}
					if _, err := s.SubmitCanvasMedia(ctx, run.UserID, media.ID, in); err != nil {
						t.Fatal(err)
					}
					if _, err := s.SubmitCanvasMedia(ctx, run.UserID, media.ID, in); err != nil {
						t.Fatal("lost-response replay failed", err)
					}
				}
				if media.Generation != nil && media.Generation.Status == "succeeded" && media.CanvasResultState == "waiting" {
					if calls.Load() != 2 {
						t.Fatal("model advanced before page save")
					}
					heldSave = true
					doc, _ := c.Get(ctx, run.UserID, canvasID)
					batch := canvas.EmptyBatch(fmt.Sprintf("93f10000-0000-4000-8000-%012d", index+10), doc.Canvas.Revision)
					batch.Access = canvas.Access{SessionID: pageID, Generation: generation}
					for _, node := range doc.Nodes {
						if node.ID == *media.CanvasNodeID {
							data := node.Data
							data.AssetID = media.Generation.Result.ID
							batch.Nodes.Update = append(batch.Nodes.Update, canvas.NodeUpdate{ID: node.ID, Changes: canvas.NodeChanges{Data: &data}})
						}
					}
					if _, err := c.Save(ctx, run.UserID, canvasID, batch); err != nil {
						t.Fatal(err)
					}
				}
			}
			time.Sleep(30 * time.Millisecond)
		}
		rows, _ := s.MediaRequests(ctx, run.UserID, run.SessionID)
		if !done || !observedWait || !heldSave || advancedWithoutReceipt.Load() || len(rows) != 1 {
			t.Fatalf("completion contract failed: mode=%s done=%v wait=%v save=%v calls=%d", mode, done, observedWait, heldSave, calls.Load())
		}
	}
}
