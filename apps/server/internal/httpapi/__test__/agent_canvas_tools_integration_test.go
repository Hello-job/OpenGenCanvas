package httpapitest

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

// The page simulator uses the real lease, ordinary atomic batch save and receipt
// ACK. The worker can only propose operations; no graph writes bypass Save.
func exerciseAgentCanvasTools(t *testing.T, ctx context.Context, service *agent.Service, canvases *canvas.Service, canvasID, sourceID string, access canvas.Access, chatID string, selection *agent.MediaSelection) []agent.MediaRequest {
	t.Helper()
	options := agent.MediaOptions{PermissionMode: "automatic", Image: selection, Context: &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: []string{sourceID}}}
	input := agent.Input{RequestID: "93c00000-0000-4000-8000-000000000001", ModelID: chatID, ModelRevision: "chat-v1:1", Text: "根据已选商品生成三张并排列", MediaOptions: &options}
	run, e := service.Accept(ctx, "media-test-user", input)
	if e != nil {
		t.Fatal(e)
	}
	bad := input
	useAsynchronousMediaSnapshot(t, service, run)
	bad.RequestID = "93c00000-0000-4000-8000-000000000002"
	opts := options
	opts.Context = &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: []string{sourceID, "93c00000-0000-4000-8000-000000000003"}}
	bad.MediaOptions = &opts
	if _, e := service.Accept(ctx, "media-test-user", bad); e == nil {
		t.Fatal("accepted deleted selected node")
	}
	if _, e := service.Accept(ctx, "media-test-other", input); e == nil {
		t.Fatal("accepted foreign canvas")
	}
	sse := func(name string, args any) string {
		delta := map[string]any{"content": "已提交画布操作"}
		finish := "stop"
		if name != "" {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("canvas_%d", time.Now().UnixNano()), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}
			finish = "tool_calls"
		}
		return "data: " + mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}) + "\n\ndata: " + mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}) + "\n\ndata: [DONE]\n\n"
	}
	index := 0
	service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		name := ""
		var args any = map[string]any{}
		switch index {
		case 0:
			name = "canvas_get_state"
		case 1, 2, 3:
			name = "generate_media"
			args = map[string]any{"kind": "image", "prompt": fmt.Sprintf("商品场景 %d", index)}
		case 4:
			name = "canvas_get_state"
		case 5:
			doc, e := canvases.Get(ctx, "media-test-user", canvasID)
			if e != nil {
				return nil, e
			}
			rows, e := service.MediaRequests(ctx, "media-test-user", run.SessionID)
			if e != nil {
				return nil, e
			}
			ids := []string{}
			for _, r := range rows {
				ids = append(ids, *r.CanvasNodeID)
			}
			name = "canvas_arrange_nodes"
			args = map[string]any{"revision": doc.Canvas.Revision, "nodeIds": ids, "layout": "grid"}
		}
		index++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(name, args)))}, nil
	})}
	pageCtx, stop := context.WithCancel(ctx)
	var wg sync.WaitGroup
	wg.Add(1)
	errs := make(chan error, 1)
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(50 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-pageCtx.Done():
				return
			case <-ticker.C:
				ops, e := service.CanvasOperations(pageCtx, "media-test-user", canvasID, "")
				if e != nil {
					if pageCtx.Err() == nil {
						errs <- e
					}
					return
				}
				for _, op := range ops {
					if op.Status != "pending" {
						continue
					}
					b := op.Batch
					b.Access = access
					if _, e = canvases.Save(pageCtx, "media-test-user", canvasID, b); e != nil {
						errs <- e
						return
					}
					if _, e = service.DecideCanvasOperation(pageCtx, "media-test-user", op.ID, "applied", ""); e != nil {
						errs <- e
						return
					}
				}
			}
		}
	}()
	e = service.Execute(ctx, run.ID)
	stop()
	wg.Wait()
	if e != nil {
		t.Fatal(e)
	}
	select {
	case e := <-errs:
		t.Fatal(e)
	default:
	}
	detail, e := service.Run(ctx, "media-test-user", run.ID, false)
	if e != nil || detail.Run.Status != "waiting_external" {
		t.Fatalf("canvas run: %s %v", mustJSON(detail), e)
	}
	rows, e := service.MediaRequests(ctx, "media-test-user", run.SessionID)
	if e != nil || len(rows) != 3 {
		t.Fatalf("dynamic count: %v %s", e, mustJSON(rows))
	}
	doc, e := canvases.Get(ctx, "media-test-user", canvasID)
	if e != nil {
		t.Fatal(e)
	}
	if len(doc.Nodes) != 4 || len(doc.Edges) != 3 {
		t.Fatalf("fixed slots remain: %d/%d", len(doc.Nodes), len(doc.Edges))
	}
	outputNodes := []canvas.Node{}
	for _, r := range rows {
		for _, n := range doc.Nodes {
			if n.ID == *r.CanvasNodeID {
				outputNodes = append(outputNodes, n)
			}
		}
	}
	for i, a := range outputNodes {
		for _, b := range outputNodes[i+1:] {
			if a.Position.X < b.Position.X+480 && b.Position.X < a.Position.X+480 && a.Position.Y < b.Position.Y+480 && b.Position.Y < a.Position.Y+480 {
				t.Fatal("layout did not reserve final media dimensions")
			}
		}
	}
	for _, r := range rows {
		if r.CanvasOperationID == nil || len(r.InputAssetIDs) != 1 || r.Status != "pending" {
			t.Fatalf("missing saved references: %s", mustJSON(r))
		}
	}
	ops, e := service.CanvasOperations(ctx, "media-test-user", canvasID, "")
	if e != nil || len(ops) != 4 {
		t.Fatal("operation count", e)
	}
	for _, op := range ops {
		if op.Status != "applied" || op.ResultRevision == nil {
			t.Fatal("missing persisted ACK")
		}
		if _, e = service.DecideCanvasOperation(ctx, "media-test-other", op.ID, "applied", ""); !errors.Is(e, agent.ErrNotFound) {
			t.Fatal("foreign ACK", e)
		}
		if _, e = service.DecideCanvasOperation(ctx, "media-test-user", op.ID, "applied", ""); e != nil {
			t.Fatal("ACK replay", e)
		}
	}
	// A later manual edit cannot claim to have been saved before an actual receipt.
	options.PermissionMode = "manual"
	input.RequestID = "93c00000-0000-4000-8000-000000000004"
	input.MediaOptions = &options
	input.Text = "添加并修改文字节点"
	manual, e := service.Accept(ctx, "media-test-user", input)
	if e != nil {
		t.Fatal(e)
	}
	calls := 0
	textID := "93c00000-0000-4000-8000-000000000005"
	service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		name := ""
		var args any = map[string]any{}
		if calls == 0 {
			name = "canvas_apply_ops"
			args = map[string]any{"revision": doc.Canvas.Revision, "operations": []any{map[string]any{"type": "add_node", "id": textID, "nodeType": "text", "content": "草稿"}, map[string]any{"type": "update_node", "nodeId": textID, "content": "已修改正文"}}}
		}
		calls++
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(name, args)))}, nil
	})}
	if e = service.Execute(ctx, manual.ID); e != nil {
		t.Fatal(e)
	}
	manualOps, e := service.CanvasOperations(ctx, "media-test-user", "", manual.SessionID)
	if e != nil || len(manualOps) != 1 {
		t.Fatalf("manual operations: %s %v", mustJSON(manualOps), e)
	}
	op := manualOps[0]
	if _, e = service.DecideCanvasOperation(ctx, "media-test-user", op.ID, "applied", ""); !errors.Is(e, agent.ErrConflict) {
		t.Fatal("ACK without receipt", e)
	}
	b := op.Batch
	b.Access = access
	tampered := b
	tampered.Nodes.Create = append([]canvas.Node{}, b.Nodes.Create...)
	tampered.Nodes.Create[0].Name = "不同请求体"
	if _, e = canvases.Save(ctx, "media-test-user", canvasID, tampered); e != nil {
		t.Fatal(e)
	}
	if _, e = service.DecideCanvasOperation(ctx, "media-test-user", op.ID, "applied", ""); !errors.Is(e, canvas.ErrConflict) {
		t.Fatal("ACK accepted different body", e)
	}
	if _, e = canvases.Save(ctx, "media-test-user", canvasID, b); !errors.Is(e, canvas.ErrConflict) {
		t.Fatal("request ID allowed changed body", e)
	}
	// The mismatched receipt leaves the operation pending, never marks it applied.
	var stored agent.CanvasOperation
	if e = service.DB.ORM.First(&stored, "id = ?", op.ID).Error; e != nil || stored.Status != "pending" {
		t.Fatal("false success", e)
	}
	// Remove the tampered test-only node via the regular save route; no worker recreation.
	latest, e := canvases.Get(ctx, "media-test-user", canvasID)
	if e != nil {
		t.Fatal(e)
	}
	del := canvas.EmptyBatch("93c00000-0000-4000-8000-000000000006", latest.Canvas.Revision)
	del.Access = access
	del.Nodes.Delete = []string{textID}
	if _, e = canvases.Save(ctx, "media-test-user", canvasID, del); e != nil {
		t.Fatal(e)
	}
	t.Run("standalone Agent upload retains canvas reference", func(t *testing.T) {
		cid := "93c00000-0000-4000-8000-000000000010"
		if _, err := canvases.Create(ctx, "media-test-user", cid, "Agent 上传引用"); err != nil {
			t.Fatal(err)
		}
		lease, err := canvases.Claim(ctx, "media-test-user", cid, canvas.LeaseInput{SessionID: access.SessionID})
		if err != nil {
			t.Fatal(err)
		}
		assetID := rows[0].InputAssetIDs[0]
		upload := agent.Input{RequestID: "93c00000-0000-4000-8000-000000000011", ModelID: chatID, ModelRevision: "chat-v1:1", Text: "生成[image 1]",
			Parts:        []agent.PromptPart{{Type: "text", Text: "生成"}, {Type: "image", AssetID: assetID}},
			MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Image: selection, Context: &canvas.AgentContext{CanvasID: cid}},
		}
		r, err := service.Accept(ctx, "media-test-user", upload)
		if err != nil {
			t.Fatal(err)
		}
		calls := 0
		service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
			name := ""
			if calls == 0 {
				name = "generate_media"
			}
			calls++
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(name, map[string]any{"kind": "image", "prompt": "商品图"})))}, nil
		})}
		if err = service.Execute(ctx, r.ID); err != nil {
			t.Fatal(err)
		}
		ops, err := service.CanvasOperations(ctx, "media-test-user", cid, "")
		if err != nil || len(ops) != 1 {
			t.Fatalf("upload proposal: %+v %v", ops, err)
		}
		if _, err = service.CanvasOperations(ctx, "media-test-other", "", r.SessionID); !errors.Is(err, agent.ErrNotFound) {
			t.Fatal("foreign upload metadata exposed", err)
		}
		var frozen agent.CanvasOperation
		if err = service.DB.ORM.First(&frozen, "id = ?", ops[0].ID).Error; err != nil {
			t.Fatal(err)
		}
		b := ops[0].Batch
		b.Access = canvas.Access{SessionID: access.SessionID, Generation: lease.Generation}
		var refID string
		for i := range b.Nodes.Create {
			n := &b.Nodes.Create[i]
			if n.Data.AssetID == assetID {
				refID = n.ID
				if n.Result == nil || n.Result.ID != assetID || n.Result.URL != "/api/v1/image-assets/"+assetID {
					t.Fatal("upload reference is missing authorized metadata")
				}
			}
			if frozen.Batch.Nodes.Create[i].Result != nil {
				t.Fatal("metadata persisted into frozen batch")
			}
			// The UI keeps metadata locally but sends only the original writable fields.
			n.Result = nil
		}
		if refID == "" {
			t.Fatal("no uploaded reference node")
		}
		saved, err := canvases.Save(ctx, "media-test-user", cid, b)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = service.DecideCanvasOperation(ctx, "media-test-user", ops[0].ID, "applied", ""); err != nil {
			t.Fatal(err)
		}
		if replay, err := canvases.Save(ctx, "media-test-user", cid, b); err != nil || replay.Canvas.Revision != saved.Canvas.Revision {
			t.Fatal("upload receipt replay failed", err)
		}
		reloaded, err := canvases.Get(ctx, "media-test-user", cid)
		if err != nil {
			t.Fatal(err)
		}
		for _, n := range reloaded.Nodes {
			if n.ID == refID && (n.Data.AssetID != assetID || n.Result == nil || n.Result.ID != assetID) {
				t.Fatal("upload reference lost on refresh")
			}
		}
		requests, err := service.MediaRequests(ctx, "media-test-user", r.SessionID)
		if err != nil || len(requests) != 1 {
			t.Fatal("missing upload media proposal", err)
		}
		accepted, err := service.SubmitCanvasMedia(ctx, "media-test-user", requests[0].ID, agent.CanvasSubmission{Revision: requests[0].Revision, CanvasRevision: saved.Canvas.Revision, SessionID: access.SessionID, LeaseGeneration: lease.Generation})
		if err != nil || accepted.Generation == nil || len(accepted.Generation.InputAssetIDs) != 1 || accepted.Generation.InputAssetIDs[0] != assetID {
			t.Fatal("upload generation did not retain reference", err)
		}
	})
	return rows
}
