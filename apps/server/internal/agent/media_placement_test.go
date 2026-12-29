package agent

import (
	"fmt"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func placementNode(id string, x, y, w, h float64) canvas.Node {
	return canvas.Node{ID: id, Position: canvas.Point{X: x, Y: y}, Size: canvas.Size{Width: w, Height: h}}
}
func assertPlacementClear(t *testing.T, nodes []canvas.Node) {
	t.Helper()
	for i, a := range nodes {
		for _, b := range nodes[i+1:] {
			if a.Position.X+a.Size.Width+mediaPlacementGap > b.Position.X &&
				b.Position.X+b.Size.Width+mediaPlacementGap > a.Position.X &&
				a.Position.Y+a.Size.Height+mediaPlacementGap > b.Position.Y &&
				b.Position.Y+b.Size.Height+mediaPlacementGap > a.Position.Y {
				t.Fatalf("nodes %s and %s overlap their reserved spacing: %+v %+v", a.ID, b.ID, a.Position, b.Position)
			}
		}
	}
}
func TestFreeMediaPosition(t *testing.T) {
	for _, tc := range []struct {
		name      string
		preferred canvas.Point
		occupied  []canvas.Node
		want      canvas.Point
	}{
		{"free negative", canvas.Point{X: -500, Y: -800}, nil, canvas.Point{X: -500, Y: -800}},
		{"right of obstacle", canvas.Point{}, []canvas.Node{placementNode("a", 0, 0, 480, 480)},
			canvas.Point{X: 576, Y: 0}},
		{"chained rightward obstacles", canvas.Point{}, []canvas.Node{
			placementNode("a", 0, 0, 480, 480), placementNode("b", 550, 0, 480, 480),
		}, canvas.Point{X: 1126, Y: 0}},
		{"horizontal gap", canvas.Point{}, []canvas.Node{placementNode("a", 576, 0, 480, 480)}, canvas.Point{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := freeMediaPosition(tc.preferred, canvas.Size{Width: 480, Height: 480}, tc.occupied)
			if got != tc.want {
				t.Fatalf("got %+v want %+v", got, tc.want)
			}
		})
	}
}
func TestPlaceMediaNodesFullCanvasBatch(t *testing.T) {
	// The collision at the preferred anchor lies beyond the model's first 20 rows.
	doc := canvas.Document{}
	for i := 0; i < 24; i++ {
		doc.Nodes = append(doc.Nodes, placementNode(fmt.Sprint(i), float64(i)*1000, -2000, 480, 480))
	}
	doc.Nodes = append(doc.Nodes,
		placementNode("reference", -576, 0, 480, 480), placementNode("obstacle", 500, 0, 900, 800))
	batch := canvas.EmptyBatch("placement", 0)
	outputs := map[string]bool{}
	for i := 0; i < 4; i++ {
		id := fmt.Sprintf("output-%d", i)
		outputs[id] = true
		batch.Nodes.Create = append(batch.Nodes.Create, placementNode(id, 0, 0, 480, 480))
	}
	batch.Edges.Create = append(batch.Edges.Create, canvas.Edge{Source: "reference", Target: "output-0"})
	placeMediaNodes(doc, &batch, outputs, nil)
	if batch.Nodes.Create[0].Position != (canvas.Point{X: 1496, Y: -288}) {
		t.Fatal("should move right past the obstacle without jumping to an unrelated project", batch.Nodes.Create)
	}
	if batch.Nodes.Create[1].Position != (canvas.Point{X: 2072, Y: -288}) ||
		batch.Nodes.Create[2].Position != (canvas.Point{X: 1496, Y: 288}) {
		t.Fatal("same-batch outputs must form a compact grid")
	}
	assertPlacementClear(t, append(append([]canvas.Node{}, doc.Nodes...), batch.Nodes.Create...))
	if doc.Nodes[24].Position.X != -576 || doc.Nodes[25].Position.Y != 0 {
		t.Fatal("existing nodes moved")
	}
}

func TestPlaceNewProductIgnoresPannedViewport(t *testing.T) {
	existing := []canvas.Node{
		placementNode("left", -8000, -4000, 480, 480),
		placementNode("right", 1200, 320, 600, 600),
	}
	for _, viewport := range []canvas.Viewport{{X: 20000, Y: -50000, Zoom: .1}, {X: -800, Y: 600, Zoom: 2}} {
		batch := canvas.EmptyBatch("new-product", 0)
		batch.Nodes.Create = []canvas.Node{placementNode("output", 0, 0, 480, 480)}
		placeMediaNodes(canvas.Document{Nodes: existing, Viewport: viewport}, &batch,
			map[string]bool{"output": true}, nil)
		if batch.Nodes.Create[0].Position != (canvas.Point{X: 1896, Y: 320}) {
			t.Fatal("new product placement followed the viewport instead of saved content")
		}
	}
}

func TestPlaceFollowupBatchAfterExistingProductBranch(t *testing.T) {
	doc := canvas.Document{Nodes: []canvas.Node{
		placementNode("source", 0, 100, 480, 480),
		placementNode("first", 576, 100, 480, 480),
		placementNode("second", 1152, 100, 480, 480),
		placementNode("unrelated", 26000, -2000, 480, 480),
	}, Edges: []canvas.Edge{{Source: "source", Target: "first"}, {Source: "first", Target: "second"}}}
	batch := canvas.EmptyBatch("followup-grid", 0)
	outputs := map[string]bool{}
	for i := 0; i < 6; i++ {
		id := fmt.Sprintf("output-%d", i)
		outputs[id] = true
		batch.Nodes.Create = append(batch.Nodes.Create, placementNode(id, 0, 0, 480, 480))
		batch.Edges.Create = append(batch.Edges.Create, canvas.Edge{Source: "source", Target: id})
	}
	placeMediaNodes(doc, &batch, outputs, nil)
	if batch.Nodes.Create[0].Position != (canvas.Point{X: 1728, Y: -188}) ||
		batch.Nodes.Create[2].Position != (canvas.Point{X: 2880, Y: -188}) ||
		batch.Nodes.Create[3].Position != (canvas.Point{X: 1728, Y: 388}) {
		t.Fatal("followup did not append to the product as a three-column grid")
	}
	assertPlacementClear(t, append(append([]canvas.Node{}, doc.Nodes...), batch.Nodes.Create...))
}
func TestPlaceMediaNodesReferencesAndViewport(t *testing.T) {
	doc := canvas.Document{Nodes: []canvas.Node{placementNode("existing", 0, 0, 480, 480)}}
	batch := canvas.EmptyBatch("placement", 0)
	batch.Nodes.Create = []canvas.Node{placementNode("upload", 0, 0, 480, 320), placementNode("output", 0, 0, 480, 480)}
	batch.Edges.Create = []canvas.Edge{{Source: "upload", Target: "output"}}
	placeMediaNodes(doc, &batch, map[string]bool{"output": true}, nil)
	assertPlacementClear(t, append(append([]canvas.Node{}, doc.Nodes...), batch.Nodes.Create...))
	if batch.Nodes.Create[0].Position == (canvas.Point{}) {
		t.Fatal("upload placed at occupied origin")
	}
	doc.Nodes = nil
	doc.Viewport.X = 800
	doc.Viewport.Y = -400
	doc.Viewport.Zoom = 2
	batch.Nodes.Create = batch.Nodes.Create[1:]
	batch.Edges.Create = nil
	placeMediaNodes(doc, &batch, map[string]bool{"output": true}, nil)
	if batch.Nodes.Create[0].Position != (canvas.Point{X: -304, Y: 296}) {
		t.Fatal("viewport anchor ignored")
	}
}
func TestPlaceMediaNodesVirtualDocumentAndExistingTarget(t *testing.T) {
	existing := placementNode("existing", 50, 100, 800, 400)
	output := placementNode("output", 0, 0, 480, 480)
	doc := canvas.Document{Nodes: []canvas.Node{existing, output}}
	batch := canvas.EmptyBatch("placement", 0)
	batch.Nodes.Create = []canvas.Node{output}
	placeMediaNodes(doc, &batch, map[string]bool{"output": true, "existing": true}, []string{"existing"})
	if batch.Nodes.Create[0].Position != (canvas.Point{X: 946, Y: 60}) {
		t.Fatalf("virtual new node treated as obstruction: %+v", batch.Nodes.Create)
	}
	if doc.Nodes[0].Position != existing.Position {
		t.Fatal("existing target mutated")
	}
}

func TestPlaceCenteredGridAvoidsObstacleAboveSource(t *testing.T) {
	source := placementNode("hero", 240, 100, 480, 400)
	obstacle := placementNode("other-product", 816, -370, 400, 270)
	doc := canvas.Document{Nodes: []canvas.Node{source, obstacle}}
	batch := canvas.EmptyBatch("mixed-heights", 0)
	outputs := map[string]bool{}
	for i, h := range []float64{480, 320, 240} {
		id := fmt.Sprint(i)
		outputs[id] = true
		batch.Nodes.Create = append(batch.Nodes.Create, placementNode(id, 0, 0, 480, h))
		batch.Edges.Create = append(batch.Edges.Create, canvas.Edge{Source: source.ID, Target: id})
	}
	placeMediaNodes(doc, &batch, outputs, nil)
	first, last := batch.Nodes.Create[0], batch.Nodes.Create[2]
	if first.Position.Y+last.Position.Y+last.Size.Height != 2*source.Position.Y+source.Size.Height {
		t.Fatal("visible grid is not centered on the source")
	}
	if first.Position.X != obstacle.Position.X+obstacle.Size.Width+mediaPlacementGap {
		t.Fatal("centered grid did not clear the obstacle", first.Position)
	}
	assertPlacementClear(t, append(doc.Nodes, batch.Nodes.Create...))
}
