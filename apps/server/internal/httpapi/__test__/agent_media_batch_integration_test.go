package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
)

func exerciseMediaBatch(t *testing.T, ctx context.Context, s *agent.Service, c *canvas.Service, router *gin.Engine, accounts *auth.Service, token, other, chatID string, selection *agent.MediaSelection, started *atomic.Int32) {
	t.Helper()
	uid := func(n int) string { return fmt.Sprintf("93f20000-0000-4000-8000-%012d", n) }
	for index, scenario := range []string{"invalid", "manual", "automatic", "uncertain"} {
		t.Run(scenario, func(t *testing.T) {
			cid, page := uid(index*10+1), uid(index*10+2)
			if _, err := c.Create(ctx, "media-test-user", cid, "批量验收"); err != nil {
				t.Fatal(err)
			}
			lease, err := c.Claim(ctx, "media-test-user", cid, canvas.LeaseInput{SessionID: page})
			if err != nil {
				t.Fatal(err)
			}
			seed := canvas.EmptyBatch(uid(1000+index), 0)
			seed.Access = canvas.Access{SessionID: page, Generation: lease.Generation}
			for i := 0; i < 25; i++ {
				x, y := float64(i)*700, -1200.0
				if i == 24 {
					x, y = 96, 96
				}
				seed.Nodes.Create = append(seed.Nodes.Create, canvas.Node{ID: uid(2000 + index*100 + i), Type: "text", SchemaVersion: 1, Name: "已有内容", Position: canvas.Point{X: x, Y: y}, Size: canvas.Size{Width: 480, Height: 300}, Data: canvas.Data{Text: "保留原位置"}})
			}
			if _, err := c.Save(ctx, "media-test-user", cid, seed); err != nil {
				t.Fatal(err)
			}
			var calls atomic.Int32
			s.Client = &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
				stage := calls.Add(1) - 1
				name, args := "ogc_read_canvas", map[string]any{}
				if stage == 1 {
					items := []any{}
					count := 4
					if scenario == "invalid" {
						count = 5
					}
					for i := 0; i < count; i++ {
						prompt := fmt.Sprintf("并发批量验收 %s %d", scenario, i)
						if scenario == "uncertain" && i == 3 {
							prompt = "ambiguous"
						}
						items = append(items, map[string]any{"kind": "image", "modelId": selection.ID, "prompt": prompt})
					}
					name, args = "ogc_create_media_batch", map[string]any{"items": items}
				}
				delta, finish := map[string]any{"content": "整组结果已核对。"}, "stop"
				if stage < 2 {
					delta, finish = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("batch_%d", stage), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}, "tool_calls"
				}
				body := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}))
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
			})}
			mode := "manual"
			if scenario == "automatic" {
				mode = "automatic"
			}
			run, err := s.Accept(ctx, "media-test-user", agent.Input{RequestID: uid(index*10 + 3), ModelID: chatID, ModelRevision: "chat-v1:1", Text: "批量四张", MediaOptions: &agent.MediaOptions{PermissionMode: mode, Image: selection, Context: &canvas.AgentContext{CanvasID: cid}}})
			if err != nil {
				t.Fatal(err)
			}
			decisionCalls := 0
			submitted, saved, observedWait := false, false, false
			deadline := time.Now().Add(35 * time.Second)
			for time.Now().Before(deadline) {
				detail, e := s.Run(ctx, run.UserID, run.ID, false)
				if e != nil {
					t.Fatal(e)
				}
				rows, e := s.MediaRequests(ctx, run.UserID, run.SessionID)
				if e != nil {
					t.Fatal(e)
				}
				if detail.Run.Status == "succeeded" || detail.Run.Status == "uncertain" {
					if scenario == "uncertain" {
						if detail.Run.Status != "uncertain" || detail.Run.ErrorCode != "media_generation_uncertain" ||
							detail.Run.RecoveryAction != "check_result" ||
							calls.Load() != 2 {
							t.Fatal("ambiguous batch must stop for reconciliation without further calls")
						}
					} else if detail.Run.Status != "succeeded" {
						t.Fatal("unexpected uncertain batch")
					}
					if scenario == "invalid" {
						ops, _ := s.CanvasOperations(ctx, run.UserID, cid, "")
						if len(rows) != 0 || len(ops) != 0 {
							t.Fatal("invalid batch left partial proposals")
						}
					} else {
						if !submitted || !saved || !observedWait || len(rows) != 4 || decisionCalls != 1 {
							t.Fatalf("missing batch lifecycle: submit=%v save=%v wait=%v count=%d calls=%d", submitted, saved, observedWait, len(rows), decisionCalls)
						}
						for _, step := range detail.Steps {
							if step.Name == "ogc_create_media_batch" {
								var receipt struct {
									IsError bool `json:"isError"`
									Details struct {
										Complete bool                 `json:"complete"`
										Requests []agent.MediaRequest `json:"requests"`
									} `json:"details"`
								}
								if json.Unmarshal(step.Result, &receipt) != nil || len(receipt.Details.Requests) != 4 || receipt.Details.Complete == (scenario == "uncertain") || receipt.IsError != (scenario == "uncertain") {
									t.Fatal("wrong aggregate completion receipt", string(step.Result))
								}
							}
						}
					}
					persisted, err := c.Get(ctx, run.UserID, cid)
					if err != nil {
						t.Fatal(err)
					}
					for _, old := range seed.Nodes.Create {
						found := false
						for _, node := range persisted.Nodes {
							if node.ID == old.ID {
								found = true
								if node.Position != old.Position {
									t.Fatal("existing node moved")
								}
							}
						}
						if !found {
							t.Fatal("existing node disappeared")
						}
					}
					for i, a := range persisted.Nodes {
						for _, b := range persisted.Nodes[i+1:] {
							if a.Position.X+a.Size.Width > b.Position.X && b.Position.X+b.Size.Width > a.Position.X && a.Position.Y+a.Size.Height > b.Position.Y && b.Position.Y+b.Size.Height > a.Position.Y {
								t.Fatalf("persisted nodes overlap: %s %s", a.ID, b.ID)
							}
						}
					}
					return
				}
				if detail.Run.Status == "waiting_external" || detail.Run.Status == "waiting_approval" {
					observedWait = true
				}
				if scenario == "automatic" && detail.Run.Status == "waiting_approval" {
					t.Fatal("automatic batch asks approval")
				}
				ops, e := s.CanvasOperations(ctx, run.UserID, cid, "")
				if e != nil {
					t.Fatal(e)
				}
				for _, op := range ops {
					if op.Status != "pending" {
						continue
					}
					if len(op.Batch.Nodes.Create) != 4 {
						t.Fatal("batch did not prepare all nodes together")
					}
					batch := op.Batch
					batch.Access = canvas.Access{SessionID: page, Generation: lease.Generation}
					if _, e := c.Save(ctx, run.UserID, cid, batch); e != nil {
						t.Fatal(e)
					}
					if _, e := s.DecideCanvasOperation(ctx, run.UserID, op.ID, "applied", ""); e != nil {
						t.Fatal(e)
					}
				}
				if len(rows) == 4 && !submitted && len(ops) == 1 && (mode == "automatic" || detail.Run.Status == "waiting_approval") {
					doc, _ := c.Get(ctx, run.UserID, cid)
					in := agent.MediaBatchDecision{Approve: true, Canvas: &agent.CanvasSubmission{Revision: 1, CanvasRevision: doc.Canvas.Revision, SessionID: page, LeaseGeneration: lease.Generation}}
					for _, row := range rows {
						in.Requests = append(in.Requests, agent.MediaBatchItem{ID: row.ID, Revision: row.Revision})
					}
					post := func(body agent.MediaBatchDecision, cookie string, want int) []agent.MediaRequest {
						t.Helper()
						request := httptest.NewRequest(
							"POST",
							"/api/v1/agent/media/"+rows[0].ID+"/batch-decision?canvasId="+cid,
							bytes.NewReader(mustJSONBytes(body)),
						)
						request.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
						request.Header.Set("Origin", accounts.PublicURL)
						request.Header.Set("Content-Type", "application/json")
						request.Header.Set("X-OpenGenCanvas-Request", "1")
						response := httptest.NewRecorder()
						router.ServeHTTP(response, request)
						if response.Code != want {
							t.Fatalf("batch status %d want %d: %s", response.Code, want, response.Body.String())
						}
						var out struct {
							Requests []agent.MediaRequest `json:"requests"`
						}
						_ = json.Unmarshal(response.Body.Bytes(), &out)
						return out.Requests
					}
					post(in, other, 404)
					partial := in
					partial.Requests = partial.Requests[:3]
					post(partial, token, 409)
					bad := in
					bad.Requests = append([]agent.MediaBatchItem{}, in.Requests...)
					bad.Requests[3].Revision++
					post(bad, token, 409)
					unchanged, _ := s.MediaRequests(ctx, run.UserID, run.SessionID)
					for _, row := range unchanged {
						if row.Status != "pending" || row.GenerationTaskID != nil {
							t.Fatal("failed decision partially submitted generation")
						}
					}
					wrongLease := in
					scope := *in.Canvas
					scope.LeaseGeneration++
					wrongLease.Canvas = &scope
					post(wrongLease, token, 423)
					accepted := post(in, token, 200)
					decisionCalls++
					replay := post(in, token, 200)
					if len(accepted) != 4 || len(replay) != 4 {
						t.Fatal("not all requests accepted")
					}
					for i := range accepted {
						if accepted[i].GenerationTaskID == nil || replay[i].GenerationTaskID == nil || *accepted[i].GenerationTaskID != *replay[i].GenerationTaskID {
							t.Fatal("lost response replay duplicated generation")
						}
					}
					submitted = true
				}
				ready := 0
				for _, row := range rows {
					if row.Generation != nil && (row.Generation.Status == "succeeded" || row.Generation.Status == "uncertain") {
						ready++
					}
				}
				if submitted && ready == 4 && !saved {
					if calls.Load() != 2 {
						t.Fatal("model advanced before all canvas saves")
					}
					if started.Load() < 4 {
						t.Fatal("four upstream posts did not overlap")
					}
					doc, _ := c.Get(ctx, run.UserID, cid)
					batch := canvas.EmptyBatch(uid(index*10+4), doc.Canvas.Revision)
					batch.Access = canvas.Access{SessionID: page, Generation: lease.Generation}
					for _, row := range rows {
						if row.Generation.Status != "succeeded" {
							continue
						}
						for _, node := range doc.Nodes {
							if node.ID == *row.CanvasNodeID {
								data := node.Data
								data.AssetID = row.Generation.Result.ID
								batch.Nodes.Update = append(batch.Nodes.Update, canvas.NodeUpdate{ID: node.ID, Changes: canvas.NodeChanges{Data: &data}})
							}
						}
					}
					if _, e := c.Save(ctx, run.UserID, cid, batch); e != nil {
						t.Fatal(e)
					}
					saved = true
				}
				if detail.Run.Status == "failed" || detail.Run.Status == "blocked" {
					t.Fatalf("batch run failed: %+v", detail.Run)
				}
				time.Sleep(30 * time.Millisecond)
			}
			t.Fatal("batch flow timed out")
		})
	}
}
