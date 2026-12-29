package httpapitest

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

func exerciseCanvasReadPages(t *testing.T, ctx context.Context, service *agent.Service, canvases *canvas.Service, modelID string) {
	t.Helper()
	const cid = "a7e00000-0000-4000-8000-000000000001"
	const sid = "a7e00000-0000-4000-8000-000000000002"
	if _, err := canvases.Create(ctx, "media-test-user", cid, "画布累计读取验收"); err != nil {
		t.Fatal(err)
	}
	lease, err := canvases.Claim(ctx, "media-test-user", cid, canvas.LeaseInput{SessionID: sid})
	if err != nil {
		t.Fatal(err)
	}
	nodes := []canvas.Node{}
	for i := 0; i < 161; i++ {
		nodes = append(nodes, canvas.Node{ID: fmt.Sprintf("a7e10000-0000-4000-8000-%012d", i), Type: "text", SchemaVersion: 1, Name: fmt.Sprintf("节点 %d", i+1), Size: canvas.Size{Width: 320, Height: 200}, Position: canvas.Point{X: float64(i%10) * 360, Y: float64(i/10) * 240}, Data: canvas.Data{Text: "读取分页验收"}})
	}
	if _, err = canvases.Save(ctx, "media-test-user", cid, canvas.Batch{Access: canvas.Access{SessionID: sid, Generation: lease.Generation}, RequestID: "a7e00000-0000-4000-8000-000000000003", Nodes: canvas.NodeBatch{Create: nodes}}); err != nil {
		t.Fatal(err)
	}
	calls := 0
	compactions := 0
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var request struct {
			Tools []any `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&request); err != nil {
			return nil, err
		}
		if len(request.Tools) == 0 {
			compactions++
			delta := map[string]any{"content": "当前目标是读取全部画布。已读记录是历史数据，继续保留未完成的分页游标和节点范围。"}
			body := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "stop"}}}))
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		}

		args := []any{map[string]any{}, map[string]any{"scope": "all"}, map[string]any{"scope": "all", "offset": 100}, map[string]any{"nodeIds": []string{nodes[0].ID}}}
		delta := map[string]any{"content": "已读取全部画布节点。"}
		finish := "stop"
		if calls < len(args) {
			delta = map[string]any{"tool_calls": []any{map[string]any{
				"index": 0, "id": fmt.Sprintf("page_%d", calls), "type": "function",
				"function": map[string]any{
					"name":      "ogc_read_canvas",
					"arguments": mustJSON(args[calls]),
				},
			}}}
			finish = "tool_calls"
		}
		calls++
		body := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	run, err := service.Accept(ctx, "media-test-user", agent.Input{RequestID: "a7e00000-0000-4000-8000-000000000004", ModelID: modelID, ModelRevision: "chat-v1:1", Text: "读取全部画布节点", MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{CanvasID: cid, SelectedNodeIDs: []string{nodes[0].ID}}}})
	if err != nil {
		t.Fatal(err)
	}
	var detail agent.Detail
	for i := 0; i < 400; i++ {
		detail, err = service.Run(ctx, "media-test-user", run.ID, false)
		if err != nil || (detail.Run.Status != "queued" && detail.Run.Status != "running") {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if err != nil || detail.Run.Status != "succeeded" {
		t.Fatalf("read failed: %v %s %s (compactions=%d)", err, detail.Run.Status, detail.Run.ErrorCode, compactions)
	}
	pages := 0
	seen := map[string]bool{}
	for _, step := range detail.Steps {
		if step.Name != "ogc_read_canvas" {
			continue
		}
		var result struct {
			Details struct {
				Nodes                          []struct{ ID string }
				Offset, NextOffset, TotalNodes int
				HasMore                        bool
				ReadMode                       string
			}
		}
		if err := json.Unmarshal(step.Result, &result); err != nil {
			t.Fatal(err)
		}
		d := result.Details
		if pages >= 4 || d.TotalNodes != 161 || len(d.Nodes) != []int{1, 100, 61, 1}[pages] || d.ReadMode != []string{"focus", "directory", "directory", "nodes"}[pages] || d.HasMore != (pages == 1) {
			t.Fatalf("page %d: %s", pages, step.Result)
		}
		if pages > 0 && pages < 3 {
			if d.Offset != []int{0, 0, 100}[pages] || d.NextOffset != []int{1, 100, 161}[pages] {
				t.Fatal("incorrect cursor")
			}
			for _, n := range d.Nodes {
				if seen[n.ID] {
					t.Fatal("duplicate node")
				}
				seen[n.ID] = true
			}
		}
		pages++
	}
	if pages != 4 || len(seen) != 161 {
		t.Fatal("incomplete directory", pages, len(seen))
	}
}
