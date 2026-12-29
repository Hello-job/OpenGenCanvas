package agent

import "opengencanvas.local/server/internal/canvas"

// Budget the whole RPC envelope, including duplicated details and JSON escaping.
func boundedCanvasState(state map[string]any, paginate bool) (any, string, error) {
	nodes := state["nodes"].([]any)
	edges := state["edges"].([]canvas.Edge)
	for len(toolResult("", state)) > toolResultMaxBytes-8*1024 {
		if !paginate || len(nodes) <= 1 {
			return map[string]any{"error": "canvas_read_size_limit",
				"message": "Read fewer nodeIds, or use canvas_read_text for node text."}, "canvas_read_size_limit", nil
		}
		nodes = nodes[:len(nodes)-1]
		visible := make(map[string]bool, len(nodes))
		for _, node := range nodes {
			visible[node.(map[string]any)["id"].(string)] = true
		}
		links := make([]canvas.Edge, 0, len(edges))
		for _, edge := range edges {
			if visible[edge.Source] || visible[edge.Target] {
				links = append(links, edge)
			}
		}
		state["nodes"], state["edges"] = nodes, links
		state["nextOffset"] = state["offset"].(int) + len(nodes)
		state["hasMore"] = true
	}
	return state, "", nil
}
