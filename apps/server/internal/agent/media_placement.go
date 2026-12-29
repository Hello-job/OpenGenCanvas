package agent

import (
	"math"
	"sort"

	"opengencanvas.local/server/internal/canvas"
)

const mediaPlacementGap = 96.0

// Keep the group's row and choose the first free position to its right. Panning
// and obstacles must never send a new group above, below or left of its anchor.
func freeMediaPosition(preferred canvas.Point, size canvas.Size, occupied []canvas.Node) canvas.Point {
	type interval struct{ left, right float64 }
	intervals := []interval{}
	for _, node := range occupied {
		if preferred.Y+size.Height+mediaPlacementGap <= node.Position.Y ||
			node.Position.Y+node.Size.Height+mediaPlacementGap <= preferred.Y {
			continue
		}
		intervals = append(intervals, interval{
			node.Position.X - size.Width - mediaPlacementGap,
			node.Position.X + node.Size.Width + mediaPlacementGap,
		})
	}
	sort.Slice(intervals, func(i, j int) bool { return intervals[i].left < intervals[j].left })
	for _, row := range intervals {
		if preferred.X > row.left && preferred.X < row.right {
			preferred.X = row.right
		}
	}
	return preferred
}

func mediaRightmostPosition(nodes []canvas.Node, fallback canvas.Point) canvas.Point {
	if len(nodes) == 0 {
		return fallback
	}
	right, top := nodes[0].Position.X+nodes[0].Size.Width, nodes[0].Position.Y
	for _, node := range nodes[1:] {
		edge := node.Position.X + node.Size.Width
		if edge > right {
			right, top = edge, node.Position.Y
		} else if edge == right {
			top = math.Min(top, node.Position.Y)
		}
	}
	return canvas.Point{X: right + mediaPlacementGap, Y: top}
}

type mediaPlacementAnchor struct {
	position canvas.Point
	// Positive only when one source node supplies the vertical center.
	sourceHeight float64
}

// Follow a selected/reference product's saved descendants so later batches append
// after its existing results, without jumping to a distant unrelated project.
func mediaAnchor(
	nodes []canvas.Node,
	edges []canvas.Edge,
	roots map[string]bool,
	fallback mediaPlacementAnchor,
) mediaPlacementAnchor {
	children := map[string][]string{}
	for _, edge := range edges {
		children[edge.Source] = append(children[edge.Source], edge.Target)
	}
	reachable, queue := map[string]bool{}, []string{}
	for id := range roots {
		reachable[id] = true
		queue = append(queue, id)
	}
	for index := 0; index < len(queue); index++ {
		for _, child := range children[queue[index]] {
			if !reachable[child] {
				reachable[child] = true
				queue = append(queue, child)
			}
		}
	}
	anchor := fallback
	matched := 0
	for _, node := range nodes {
		if roots[node.ID] {
			if matched == 0 {
				anchor.position.Y = node.Position.Y
				anchor.sourceHeight = node.Size.Height
			} else {
				anchor.position.Y = math.Min(anchor.position.Y, node.Position.Y)
				anchor.sourceHeight = 0
			}
			matched++
		}
	}
	if matched == 0 {
		return fallback
	}
	branch := []canvas.Node{}
	for _, node := range nodes {
		if reachable[node.ID] {
			branch = append(branch, node)
		}
	}
	anchor.position.X = mediaRightmostPosition(branch, fallback.position).X
	return anchor
}

func placeMediaOutputs(
	batch *canvas.Batch,
	outputs map[string]bool,
	anchor mediaPlacementAnchor,
	occupied []canvas.Node,
) {
	indices := []int{}
	width, height := 0.0, 0.0
	for i, node := range batch.Nodes.Create {
		if outputs[node.ID] {
			indices = append(indices, i)
			width = math.Max(width, node.Size.Width)
			height = math.Max(height, node.Size.Height)
		}
	}
	if len(indices) == 0 {
		return
	}
	columns := min(3, int(math.Ceil(math.Sqrt(float64(len(indices))))))
	rows := (len(indices) + columns - 1) / columns
	size := canvas.Size{
		Width:  float64(columns)*(width+mediaPlacementGap) - mediaPlacementGap,
		Height: float64(rows)*(height+mediaPlacementGap) - mediaPlacementGap,
	}
	// The final row may contain shorter nodes than the grid cell height.
	lastRowHeight := 0.0
	for _, index := range indices[(rows-1)*columns:] {
		lastRowHeight = math.Max(lastRowHeight, batch.Nodes.Create[index].Size.Height)
	}
	size.Height -= height - lastRowHeight
	preferred := anchor.position
	if anchor.sourceHeight > 0 {
		preferred.Y += (anchor.sourceHeight - size.Height) / 2
	}
	origin := freeMediaPosition(preferred, size, occupied)
	for i, index := range indices {
		batch.Nodes.Create[index].Position = canvas.Point{
			X: origin.X + float64(i%columns)*(width+mediaPlacementGap),
			Y: origin.Y + float64(i/columns)*(height+mediaPlacementGap),
		}
	}
}

// Only new nodes are positioned. Existing targets and unrelated content retain
// their coordinates. Use every owned node, never only the model's paged directory.
func placeMediaNodes(doc canvas.Document, batch *canvas.Batch, outputs map[string]bool, selected []string) {
	created := map[string]bool{}
	for _, node := range batch.Nodes.Create {
		created[node.ID] = true
	}
	occupied := []canvas.Node{}
	for _, node := range doc.Nodes {
		if !created[node.ID] {
			occupied = append(occupied, node)
		}
	}
	zoom := doc.Viewport.Zoom
	if zoom <= 0 {
		zoom = 1
	}
	viewport := canvas.Point{X: -doc.Viewport.X/zoom + mediaPlacementGap, Y: -doc.Viewport.Y/zoom + mediaPlacementGap}
	preferred := mediaPlacementAnchor{position: mediaRightmostPosition(occupied, viewport)}
	anchors := map[string]bool{}
	for _, id := range selected {
		anchors[id] = true
	}
	preferred = mediaAnchor(occupied, doc.Edges, anchors, preferred)
	for i := range batch.Nodes.Create {
		node := &batch.Nodes.Create[i]
		if !outputs[node.ID] {
			node.Position = freeMediaPosition(preferred.position, node.Size, occupied)
			occupied = append(occupied, *node)
		}
	}
	references := map[string]bool{}
	for _, edge := range batch.Edges.Create {
		references[edge.Source] = true
	}
	preferred = mediaAnchor(occupied, doc.Edges, references, preferred)
	placeMediaOutputs(batch, outputs, preferred, occupied)
}
