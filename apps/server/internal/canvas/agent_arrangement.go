package canvas

import (
	"math"
	"sort"
)

const agentHorizontalGap = 160.0
const agentVerticalGap = 96.0

type agentLayout struct {
	nodes    map[string]Node
	parents  map[string][]string
	children map[string][]string
	levels   map[string]int
	order    []string
}

func agentLayoutSize(n Node) Size {
	size := n.Size
	if n.Type == "image" || n.Type == "video" {
		size.Width = math.Max(size.Width, 480)
		size.Height = math.Max(size.Height, 480)
	}
	return size
}

func newAgentLayout(nodes []Node, edges []Edge) (agentLayout, error) {
	g := agentLayout{
		nodes: map[string]Node{}, parents: map[string][]string{}, children: map[string][]string{},
		levels: map[string]int{},
	}
	ordered := append([]Node{}, nodes...)
	sort.SliceStable(ordered, func(i, j int) bool {
		a, b := ordered[i], ordered[j]
		if a.Position.Y != b.Position.Y {
			return a.Position.Y < b.Position.Y
		}
		if a.Position.X != b.Position.X {
			return a.Position.X < b.Position.X
		}
		return a.ID < b.ID
	})
	for _, n := range ordered {
		g.nodes[n.ID] = n
	}
	for _, edge := range edges {
		if _, ok := g.nodes[edge.Source]; !ok {
			continue
		}
		if _, ok := g.nodes[edge.Target]; !ok {
			continue
		}
		g.parents[edge.Target] = append(g.parents[edge.Target], edge.Source)
		g.children[edge.Source] = append(g.children[edge.Source], edge.Target)
	}
	degree := map[string]int{}
	queue := []string{}
	for _, n := range ordered {
		degree[n.ID] = len(g.parents[n.ID])
		if degree[n.ID] == 0 {
			queue = append(queue, n.ID)
		}
		sort.Strings(g.children[n.ID])
		sort.Strings(g.parents[n.ID])
	}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		g.order = append(g.order, id)
		for _, child := range g.children[id] {
			g.levels[child] = max(g.levels[child], g.levels[id]+1)
			degree[child]--
			if degree[child] == 0 {
				queue = append(queue, child)
			}
		}
	}
	if len(g.order) != len(nodes) {
		return g, ErrInvalid
	}
	return g, nil
}

// AgentArrangement returns ordinary position edits, preserving the normal
// revision, approval, lease and atomic save path. Omitted layout follows edges.
func AgentArrangement(doc Document, ids []string, layout string) ([]AgentOp, error) {
	if len(ids) == 0 || len(ids) > 50 {
		return nil, ErrInvalid
	}
	if layout != "" && layout != "graph" && layout != "grid" && layout != "horizontal" && layout != "vertical" {
		return nil, ErrInvalid
	}
	nodes, seen := []Node{}, map[string]bool{}
	available := map[string]Node{}
	for _, n := range doc.Nodes {
		available[n.ID] = n
	}
	for _, id := range ids {
		if seen[id] {
			return nil, ErrInvalid
		}
		seen[id] = true
		n, ok := available[id]
		if !ok {
			return nil, ErrNotFound
		}
		if containerNode(n) {
			return nil, ErrInvalid
		}
		nodes = append(nodes, n)
	}
	x, y := nodes[0].Position.X, nodes[0].Position.Y
	w, h := 0.0, 0.0
	for _, n := range nodes {
		x, y = math.Min(x, n.Position.X), math.Min(y, n.Position.Y)
		size := agentLayoutSize(n)
		w, h = math.Max(w, size.Width), math.Max(h, size.Height)
	}
	positions := map[string]Point{}
	if layout == "" || layout == "graph" {
		g, err := newAgentLayout(nodes, doc.Edges)
		if err != nil {
			return nil, err
		}
		positions = g.positions(Point{X: x, Y: y})
	} else {
		columns := int(math.Ceil(math.Sqrt(float64(len(nodes)))))
		if layout == "horizontal" {
			columns = len(nodes)
		} else if layout == "vertical" {
			columns = 1
		}
		for i, n := range nodes {
			positions[n.ID] = Point{X: x + float64(i%columns)*(w+64), Y: y + float64(i/columns)*(h+64)}
		}
	}
	ops := []AgentOp{}
	for _, n := range nodes {
		p := positions[n.ID]
		ops = append(ops, AgentOp{Type: "update_node", NodeID: n.ID, X: &p.X, Y: &p.Y})
	}
	return ops, nil
}

func (g agentLayout) components() [][]string {
	components, standalone := [][]string{}, []string{}
	seen := map[string]bool{}
	for _, id := range g.order {
		if seen[id] {
			continue
		}
		if len(g.parents[id])+len(g.children[id]) == 0 {
			standalone = append(standalone, id)
			continue
		}
		component, queue := []string{}, []string{id}
		for len(queue) > 0 {
			current := queue[0]
			queue = queue[1:]
			if seen[current] {
				continue
			}
			seen[current] = true
			component = append(component, current)
			queue = append(queue, g.parents[current]...)
			queue = append(queue, g.children[current]...)
		}
		components = append(components, component)
	}
	for _, id := range standalone {
		components = append(components, []string{id})
	}
	return components
}

func (g agentLayout) positions(origin Point) map[string]Point {
	widths := make([]float64, len(g.order))
	for _, id := range g.order {
		level := g.levels[id]
		widths[level] = math.Max(widths[level], agentLayoutSize(g.nodes[id]).Width)
	}
	xs := make([]float64, len(widths))
	x := origin.X
	for i, width := range widths {
		xs[i], x = x, x+width+agentHorizontalGap
	}
	positions := map[string]Point{}
	band := origin.Y
	for _, component := range g.components() {
		columns := make([][]string, len(widths))
		for _, id := range component {
			level := g.levels[id]
			columns[level] = append(columns[level], id)
		}
		g.placeColumns(columns, xs, positions)
		top, bottom := math.Inf(1), math.Inf(-1)
		for _, id := range component {
			top = math.Min(top, positions[id].Y)
			bottom = math.Max(bottom, positions[id].Y+agentLayoutSize(g.nodes[id]).Height)
		}
		for _, id := range component {
			p := positions[id]
			p.Y += band - top
			positions[id] = p
		}
		band += bottom - top + 192
	}
	return positions
}

func (g agentLayout) placeColumns(columns [][]string, xs []float64, positions map[string]Point) {
	for level, column := range columns {
		// Parents occupy earlier columns. Their centers keep sibling families together.
		preferred := func(id string) float64 {
			center, count := 0.0, 0
			for _, parent := range g.parents[id] {
				if g.levels[parent]+1 == level {
					center += positions[parent].Y + agentLayoutSize(g.nodes[parent]).Height/2
					count++
				}
			}
			if count == 0 {
				return g.nodes[id].Position.Y
			}
			return center / float64(count)
		}
		sort.SliceStable(column, func(i, j int) bool { return preferred(column[i]) < preferred(column[j]) })
		bottom := math.Inf(-1)
		for _, id := range column {
			size := agentLayoutSize(g.nodes[id])
			y := math.Max(bottom, preferred(id)-size.Height/2)
			positions[id] = Point{X: xs[level], Y: y}
			bottom = y + size.Height + agentVerticalGap
		}
	}
	g.centerBranches(columns, positions)
}

func (g agentLayout) centerBranches(columns [][]string, positions map[string]Point) {
	// Center parents over their immediate branches; shortcut references do not
	// pull a parent across unrelated descendants. Preserve spacing within a column.
	for level := len(columns) - 1; level >= 0; level-- {
		bottom := math.Inf(-1)
		for _, id := range columns[level] {
			top, end := math.Inf(1), math.Inf(-1)
			for _, child := range g.children[id] {
				if g.levels[child] == level+1 {
					top = math.Min(top, positions[child].Y)
					end = math.Max(end, positions[child].Y+agentLayoutSize(g.nodes[child]).Height)
				}
			}
			p, size := positions[id], agentLayoutSize(g.nodes[id])
			if !math.IsInf(top, 1) {
				p.Y = (top + end - size.Height) / 2
			}
			p.Y = math.Max(p.Y, bottom)
			positions[id] = p
			bottom = p.Y + size.Height + agentVerticalGap
		}
	}
}
