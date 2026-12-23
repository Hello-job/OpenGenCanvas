package canvas

import (
	"errors"
	"fmt"
	"reflect"
	"testing"
)

func agentLayoutNode(index int, kind string, x, y float64) Node {
	return Node{
		ID: fmt.Sprintf("a1100000-0000-4000-8000-%012d", index), Type: kind,
		SchemaVersion: 1, Name: fmt.Sprint(index), Position: Point{X: x, Y: y},
		Size: Size{Width: 480, Height: 270},
	}
}

func agentLayoutEdge(index int, source, target Node, order int) Edge {
	port := "reference-" + source.Type
	if source.Type == "text" {
		port = "prompt"
	}
	return Edge{
		ID:     fmt.Sprintf("e1100000-0000-4000-8000-%012d", index),
		Source: source.ID, Target: target.ID, SourcePort: source.Type, TargetPort: port, Order: order,
	}
}

func arrangedAgentNodes(t *testing.T, doc Document, ids []string, layout string) []Node {
	t.Helper()
	ops, err := AgentArrangement(doc, ids, layout)
	if err != nil {
		t.Fatal(err)
	}
	batch, err := CompileAgentArrangement(doc, "layout", ops)
	if err != nil {
		t.Fatal(err)
	}
	if !PositionOnlyBatch(batch) {
		t.Fatal("arrangement includes content or viewport writes")
	}
	nodes := append([]Node{}, doc.Nodes...)
	for i := range nodes {
		for _, update := range batch.Nodes.Update {
			if nodes[i].ID == update.ID {
				nodes[i].Position = *update.Changes.Position
			}
		}
	}
	return nodes
}

func assertAgentNodesClear(t *testing.T, nodes []Node) {
	t.Helper()
	for i, a := range nodes {
		for _, b := range nodes[i+1:] {
			as, bs := agentLayoutSize(a), agentLayoutSize(b)
			if a.Position.X+as.Width > b.Position.X && b.Position.X+bs.Width > a.Position.X &&
				a.Position.Y+as.Height > b.Position.Y && b.Position.Y+bs.Height > a.Position.Y {
				t.Fatalf("overlap: %s at %+v, %s at %+v", a.Name, a.Position, b.Name, b.Position)
			}
		}
	}
}

func TestAgentGraphArrangementBranchesMergeAndShortcut(t *testing.T) {
	nodes := []Node{
		agentLayoutNode(1, "text", -100, 0), agentLayoutNode(2, "image", -100, 900),
		agentLayoutNode(3, "image", -100, 300), agentLayoutNode(4, "video", -100, 600),
		agentLayoutNode(5, "text", -100, 1200),
	}
	nodes[2].Size = Size{Width: 800, Height: 700}
	edges := []Edge{
		agentLayoutEdge(1, nodes[0], nodes[1], 0), agentLayoutEdge(2, nodes[0], nodes[2], 0),
		agentLayoutEdge(3, nodes[1], nodes[3], 0), agentLayoutEdge(4, nodes[2], nodes[3], 1),
		agentLayoutEdge(5, nodes[0], nodes[3], 2),
	}
	ids := []string{nodes[3].ID, nodes[1].ID, nodes[4].ID, nodes[0].ID, nodes[2].ID}
	doc := Document{Nodes: nodes, Edges: edges}
	got := arrangedAgentNodes(t, doc, ids, "")
	if got[1].Position.X != got[2].Position.X {
		t.Fatal("siblings occupy different stages")
	}
	for _, edge := range edges {
		var source, target Node
		for _, n := range got {
			if n.ID == edge.Source {
				source = n
			}
			if n.ID == edge.Target {
				target = n
			}
		}
		if source.Position.X+agentLayoutSize(source).Width >= target.Position.X {
			t.Fatalf("edge does not flow right: %+v", edge)
		}
	}
	if got[4].Position.Y <= got[3].Position.Y+agentLayoutSize(got[3]).Height {
		t.Fatal("standalone node mixed into the relationship columns")
	}
	assertAgentNodesClear(t, got)
	again := arrangedAgentNodes(t, Document{Nodes: got, Edges: edges}, ids, "graph")
	if !reflect.DeepEqual(got, again) {
		t.Fatalf("arrangement is not stable:\n%+v\n%+v", got, again)
	}
	if !reflect.DeepEqual(doc.Nodes, nodes) || !reflect.DeepEqual(got[3].Data, nodes[3].Data) {
		t.Fatal("arrangement mutated content")
	}
}

func TestAgentArrangementScopeAndExplicitLayouts(t *testing.T) {
	a, b := agentLayoutNode(1, "text", 0, 0), agentLayoutNode(2, "image", 0, 800)
	c := agentLayoutNode(3, "text", 5000, 5000)
	doc := Document{Nodes: []Node{a, b, c}, Edges: []Edge{agentLayoutEdge(1, a, b, 0)}}
	ids := []string{b.ID, a.ID}
	for _, layout := range []string{"graph", "grid", "horizontal", "vertical"} {
		t.Run(layout, func(t *testing.T) {
			got := arrangedAgentNodes(t, doc, ids, layout)
			if got[2].Position != c.Position {
				t.Fatal("unlisted node moved")
			}
			if layout == "horizontal" && got[1].Position.X >= got[0].Position.X {
				t.Fatal("explicit horizontal order was ignored")
			}
			if layout == "vertical" && got[1].Position.Y >= got[0].Position.Y {
				t.Fatal("explicit vertical order was ignored")
			}
		})
	}
	for _, ids := range [][]string{nil, {a.ID, a.ID}, {"missing"}} {
		if _, err := AgentArrangement(doc, ids, "graph"); err == nil {
			t.Fatal("invalid selection accepted", ids)
		}
	}
	if _, err := AgentArrangement(doc, []string{a.ID}, "invalid"); err == nil {
		t.Fatal("invalid layout accepted")
	}
}

func TestAgentAdditionsFollowEdgesAndPreserveExistingPositions(t *testing.T) {
	source := agentLayoutNode(1, "text", -1000, -200)
	obstacle := agentLayoutNode(2, "text", -360, -200)
	a, b, c := agentLayoutNode(3, "image", 0, 0), agentLayoutNode(4, "image", 0, 0), agentLayoutNode(5, "video", 0, 0)
	doc := Document{Nodes: []Node{source, obstacle}}
	ops := []AgentOp{}
	for _, n := range []Node{a, b, c} {
		ops = append(ops, AgentOp{Type: "add_node", ID: n.ID, NodeType: n.Type})
	}
	for i, edge := range []Edge{
		agentLayoutEdge(1, source, a, 0), agentLayoutEdge(2, source, b, 0),
		agentLayoutEdge(3, a, c, 0), agentLayoutEdge(4, b, c, 1),
	} {
		ops = append(ops, AgentOp{
			Type: "connect_nodes", ID: agentLayoutEdge(i+1, source, a, 0).ID, Source: edge.Source, Target: edge.Target,
		})
	}
	batch, err := CompileAgentOps(doc, "placement", ops)
	if err != nil {
		t.Fatal(err)
	}
	got := batch.Nodes.Create
	if len(batch.Nodes.Update) != 0 ||
		doc.Nodes[0].Position != source.Position || doc.Nodes[1].Position != obstacle.Position {
		t.Fatal("existing content moved")
	}
	if got[0].Position.X != got[1].Position.X || got[2].Position.X <= got[1].Position.X+480 {
		t.Fatalf("branch/merge hierarchy lost: %+v", got)
	}
	if got[0].Position.X <= source.Position.X+source.Size.Width {
		t.Fatal("output is not to the right of its source")
	}
	assertAgentNodesClear(t, append(append([]Node{}, doc.Nodes...), got...))
	freshOps := append([]AgentOp{{Type: "add_node", ID: source.ID, NodeType: source.Type}}, ops...)
	fresh, err := CompileAgentOps(Document{}, "fresh", freshOps)
	if err != nil {
		t.Fatal(err)
	}
	if fresh.Nodes.Create[0].Position.X+480 >= fresh.Nodes.Create[1].Position.X ||
		fresh.Nodes.Create[1].Position.X != fresh.Nodes.Create[2].Position.X ||
		fresh.Nodes.Create[2].Position.X+480 >= fresh.Nodes.Create[3].Position.X {
		t.Fatal("new workflow hierarchy lost", fresh.Nodes.Create)
	}
	assertAgentNodesClear(t, fresh.Nodes.Create)
	// Explicit coordinates remain authoritative, even if the user chooses a vertical chain.
	x, y := -3000.0, 2500.0
	ops[0].X, ops[0].Y = &x, &y
	batch, err = CompileAgentOps(doc, "pinned", ops)
	if err != nil || batch.Nodes.Create[0].Position != (Point{X: x, Y: y}) {
		t.Fatalf("explicit coordinates changed: %+v %v", batch.Nodes.Create, err)
	}
}

func TestAgentReferenceToTextDeliverable(t *testing.T) {
	source := agentLayoutNode(1, "image", 0, 0)
	target := agentLayoutNode(2, "text", 0, 0)
	doc := Document{Nodes: []Node{source}}
	add := AgentOp{Type: "add_node", ID: target.ID, NodeType: target.Type}
	edge := agentLayoutEdge(1, source, target, 0)
	link := AgentOp{Type: "connect_nodes", ID: edge.ID, Source: source.ID, Target: target.ID}
	if _, err := CompileAgentOps(doc, "with-link", []AgentOp{add, link}); !errors.Is(err, ErrAgentTextInput) {
		t.Fatalf("expected a text input diagnostic, got %v", err)
	}
	batch, err := CompileAgentOps(doc, "without-link", []AgentOp{add})
	if err != nil || len(batch.Nodes.Create) != 1 || len(batch.Edges.Create) != 0 {
		t.Fatalf("standalone text proposal: %+v, %v", batch, err)
	}
}
