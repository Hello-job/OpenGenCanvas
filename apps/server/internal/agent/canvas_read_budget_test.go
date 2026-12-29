package agent

import (
	"fmt"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestCanvasReadBytePagination(t *testing.T) {
	nodes := make([]any, 57)
	for i := range nodes {
		nodes[i] = map[string]any{"id": fmt.Sprint(i), "content": strings.Repeat("中文\"\\", 300)}
	}
	offset := 0
	for offset < len(nodes) {
		state := map[string]any{"nodes": nodes[offset:], "edges": []canvas.Edge{},
			"offset": offset, "nextOffset": len(nodes), "hasMore": false, "totalNodes": len(nodes)}
		value, code, err := boundedCanvasState(state, true)
		if err != nil || code != "" {
			t.Fatalf("read: %s %v", code, err)
		}
		if len(toolResult("", value)) > toolResultMaxBytes {
			t.Fatal("serialized envelope exceeds transport limit")
		}
		page := state["nodes"].([]any)
		for i, node := range page {
			if node.(map[string]any)["id"] != fmt.Sprint(offset+i) {
				t.Fatal("page lost node ordering")
			}
		}
		next := state["nextOffset"].(int)
		if next <= offset || next != offset+len(page) {
			t.Fatal("pagination failed to advance")
		}
		if state["hasMore"] != (next < len(nodes)) {
			t.Fatal("incorrect continuation flag")
		}
		if offset == 0 && next == len(nodes) {
			t.Fatal("fixture must exercise byte pagination")
		}
		offset = next
	}
}

func TestCanvasExactReadSizeLimit(t *testing.T) {
	state := map[string]any{
		"nodes": []any{map[string]any{"id": "large", "content": strings.Repeat("字", 70000)}},
		"edges": []canvas.Edge{},
	}
	for _, paginate := range []bool{false, true} {
		value, code, err := boundedCanvasState(state, paginate)
		if err != nil || code != "canvas_read_size_limit" || len(toolResult(code, value)) > toolResultMaxBytes {
			t.Fatal("oversized exact/single-node read must return a recoverable tool error")
		}
	}
}

// A response above the former 128 KiB cap should now fit in one page.
func TestCanvasReadExpandedBudget(t *testing.T) {
	state := map[string]any{
		"nodes": []any{map[string]any{"id": "one", "content": strings.Repeat("字", 25000)}},
		"edges": []canvas.Edge{}, "offset": 0, "nextOffset": 1, "hasMore": false,
	}
	value, code, err := boundedCanvasState(state, true)
	size := len(toolResult(code, value))
	if err != nil || code != "" || size <= 128*1024 || size > toolResultMaxBytes || state["hasMore"] != false {
		t.Fatalf("expanded budget rejected valid page: size=%d code=%s err=%v", size, code, err)
	}
}
