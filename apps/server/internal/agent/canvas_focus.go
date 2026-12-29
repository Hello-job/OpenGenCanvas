package agent

import "opengencanvas.local/server/internal/canvas"

// Preserve explicit reference order, then include only one-hop neighbors. Never
// traverse through a neighbor into the rest of the canvas.
func focusedCanvasNodes(doc canvas.Document, roots []string) ([]canvas.Node, bool) {
	byID := map[string]canvas.Node{}
	for _, node := range doc.Nodes {
		byID[node.ID] = node
	}
	selected, included := map[string]bool{}, map[string]bool{}
	result := []canvas.Node{}
	for _, id := range roots {
		node, ok := byID[id]
		if !ok {
			return nil, true
		}
		selected[id] = true
		if !included[id] {
			result = append(result, node)
			included[id] = true
		}
	}
	neighbors := map[string]bool{}
	for id := range selected {
		node := byID[id]
		if node.Data.Group != nil {
			for _, member := range node.Data.Group.Members {
				neighbors[member] = true
			}
		}
		if node.Data.Storyboard != nil {
			for _, slot := range node.Data.Storyboard.Slots {
				if slot != nil {
					neighbors[*slot] = true
				}
			}
		}
	}
	for _, edge := range doc.Edges {
		if selected[edge.Source] {
			neighbors[edge.Target] = true
		}
		if selected[edge.Target] {
			neighbors[edge.Source] = true
		}
	}
	for _, node := range doc.Nodes {
		if neighbors[node.ID] && !included[node.ID] {
			result = append(result, node)
			included[node.ID] = true
		}
	}
	return result, false
}
