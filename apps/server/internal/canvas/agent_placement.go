package canvas

import "math"

func finalizeAgentPositions(nodes map[string]Node, edges map[string]Edge, created map[string]bool, ops []AgentOp) bool {
	if !validateGraph(nodes, edges) {
		return false
	}
	if len(created) == 0 {
		return true
	}
	fixed := map[string]bool{}
	for _, op := range ops {
		if op.X != nil || op.Y != nil {
			fixed[op.ID] = true
			fixed[op.NodeID] = true
		}
	}
	list, links, occupied := []Node{}, []Edge{}, []Node{}
	origin := Point{X: agentHorizontalGap, Y: 0}
	for id, n := range nodes {
		list = append(list, n)
		if !created[id] || fixed[id] {
			fixed[id] = true
			occupied = append(occupied, n)
			origin.X = math.Max(origin.X, n.Position.X+agentLayoutSize(n).Width+agentHorizontalGap)
		}
	}
	for _, edge := range edges {
		links = append(links, edge)
	}
	g, err := newAgentLayout(list, links)
	if err != nil {
		return false
	}
	for _, id := range g.order {
		if !created[id] || fixed[id] {
			continue
		}
		n := nodes[id]
		n.Position = agentAdditionAnchor(g, nodes, fixed, id, origin)
		n.Position = freeAgentPosition(n.Position, agentLayoutSize(n), occupied)
		nodes[id] = n
		occupied = append(occupied, n)
	}
	return validateGraph(nodes, edges)
}

func agentAdditionAnchor(g agentLayout, nodes map[string]Node, fixed map[string]bool, id string, fallback Point) Point {
	size := agentLayoutSize(nodes[id])
	x, center := math.Inf(-1), 0.0
	for _, parent := range g.parents[id] {
		n := nodes[parent]
		bounds := agentLayoutSize(n)
		x = math.Max(x, n.Position.X+bounds.Width+agentHorizontalGap)
		center += n.Position.Y + bounds.Height/2
	}
	if len(g.parents[id]) > 0 {
		return Point{X: x, Y: center/float64(len(g.parents[id])) - size.Height/2}
	}
	// A new upstream node can connect to an existing target. Keep that target fixed.
	x, count := math.Inf(1), 0
	for _, child := range g.children[id] {
		if !fixed[child] || g.levels[child] != g.levels[id]+1 {
			continue
		}
		n := nodes[child]
		x = math.Min(x, n.Position.X-size.Width-agentHorizontalGap)
		center += n.Position.Y + agentLayoutSize(n).Height/2
		count++
	}
	if count > 0 {
		return Point{X: x, Y: center/float64(count) - size.Height/2}
	}
	return fallback
}

func freeAgentPosition(p Point, size Size, occupied []Node) Point {
	for {
		bottom := p.Y
		for _, n := range occupied {
			bounds := agentLayoutSize(n)
			if p.X+size.Width+agentHorizontalGap <= n.Position.X ||
				n.Position.X+bounds.Width+agentHorizontalGap <= p.X ||
				p.Y+size.Height+agentVerticalGap <= n.Position.Y ||
				n.Position.Y+bounds.Height+agentVerticalGap <= p.Y {
				continue
			}
			bottom = math.Max(bottom, n.Position.Y+bounds.Height+agentVerticalGap)
		}
		if bottom == p.Y {
			return p
		}
		p.Y = bottom
	}
}
