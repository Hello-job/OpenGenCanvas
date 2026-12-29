package agent

import (
	"opengencanvas.local/server/internal/canvas"
	"testing"
)

func TestFocusedCanvasNodes(t *testing.T) {
	doc := canvas.Document{Nodes: []canvas.Node{{ID: "a"}, {ID: "b"}, {ID: "c"}, {ID: "d"}, {ID: "unrelated"}}, Edges: []canvas.Edge{{Source: "a", Target: "b"}, {Source: "c", Target: "a"}, {Source: "b", Target: "d"}}}
	nodes, missing := focusedCanvasNodes(doc, []string{"a", "a"})
	if missing || len(nodes) != 3 || nodes[0].ID != "a" || nodes[1].ID != "b" || nodes[2].ID != "c" {
		t.Fatalf("focus leaked or lost direct references: %+v", nodes)
	}
	if _, missing := focusedCanvasNodes(doc, []string{"deleted"}); !missing {
		t.Fatal("must not silently fall back to whole canvas")
	}
	doc.Nodes[0].Data.Group = &canvas.GroupData{Members: []string{"d"}}
	nodes, missing = focusedCanvasNodes(doc, []string{"a"})
	if missing || len(nodes) != 4 || nodes[3].ID != "d" {
		t.Fatal("selected group lost its members")
	}

}
