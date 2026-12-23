package canvas

import (
	"fmt"
	"math"
	"sort"
)

var ErrAgentTextInput = fmt.Errorf("%w: text nodes have no input port", ErrInvalid)

type AgentContext struct {
	CanvasID        string   `json:"canvasId"`
	SelectedNodeIDs []string `json:"selectedNodeIds"`
}
type AgentOp struct {
	Type     string   `json:"type"`
	ID       string   `json:"id,omitempty"`
	NodeID   string   `json:"nodeId,omitempty"`
	NodeType string   `json:"nodeType,omitempty"`
	Name     *string  `json:"name,omitempty"`
	Content  *string  `json:"content,omitempty"`
	X        *float64 `json:"x,omitempty"`
	Y        *float64 `json:"y,omitempty"`
	Source   string   `json:"sourceNodeId,omitempty"`
	Target   string   `json:"targetNodeId,omitempty"`
}

func EmptyBatch(requestID string, revision int64) Batch {
	return Batch{RequestID: requestID, BaseRevision: revision, Nodes: NodeBatch{Create: []Node{}, Update: []NodeUpdate{}, Delete: []string{}}, Edges: EdgeBatch{Create: []Edge{}, Update: []EdgeUpdate{}, Delete: []string{}}}
}

// CompileAgentOps uses the same node/graph rules as ordinary saves. It never persists.
func CompileAgentOps(doc Document, requestID string, ops []AgentOp) (Batch, error) {
	return compileAgentOps(doc, requestID, ops, 20)
}
func CompileAgentArrangement(doc Document, requestID string, ops []AgentOp) (Batch, error) {
	for _, op := range ops {
		if op.Type != "update_node" || op.Name != nil || op.Content != nil || op.X == nil || op.Y == nil {
			return Batch{}, ErrInvalid
		}
	}
	b, err := compileAgentOps(doc, requestID, ops, 50)
	if err != nil {
		return b, err
	}
	for i := range b.Nodes.Update {
		b.Nodes.Update[i].Changes = NodeChanges{Position: b.Nodes.Update[i].Changes.Position}
	}
	return b, nil
}
func compileAgentOps(doc Document, requestID string, ops []AgentOp, limit int) (Batch, error) {
	b := EmptyBatch(requestID, doc.Canvas.Revision)
	if len(ops) < 1 || len(ops) > limit {
		return b, ErrInvalid
	}
	nodes, edges := map[string]Node{}, map[string]Edge{}
	for _, n := range doc.Nodes {
		n.Result = nil
		nodes[n.ID] = n
	}
	for _, edge := range doc.Edges {
		edges[edge.ID] = edge
	}
	created, updated := map[string]bool{}, map[string]bool{}
	right := 0.0
	for _, n := range nodes {
		right = math.Max(right, n.Position.X+n.Size.Width)
	}
	for i, op := range ops {
		switch op.Type {
		case "add_node":
			if op.NodeID != "" || op.Source != "" || op.Target != "" {
				return b, ErrInvalid
			}
			if !validID(op.ID) || (op.NodeType != "text" && op.NodeType != "image" && op.NodeType != "video") {
				return b, ErrInvalid
			}
			if _, exists := nodes[op.ID]; exists {
				return b, ErrConflict
			}
			name := fmt.Sprintf("%s %d", op.NodeType, i+1)
			if op.Name != nil {
				name = *op.Name
			}
			position := Point{right + 80, float64(i) * 360}
			if op.X != nil {
				position.X = *op.X
			}
			if op.Y != nil {
				position.Y = *op.Y
			}
			n := Node{ID: op.ID, Type: op.NodeType, SchemaVersion: 1, Name: name, Position: position, Size: Size{480, 270}}
			if op.Content != nil {
				if n.Type == "text" {
					n.Data.Text = *op.Content
				} else {
					n.Data.Prompt = *op.Content
					n.Data.PromptParts = nil
				}
			}
			nodes[n.ID] = n
			created[n.ID] = true
		case "update_node":
			if op.ID != "" || op.NodeType != "" || op.Source != "" || op.Target != "" {
				return b, ErrInvalid
			}
			n, ok := nodes[op.NodeID]
			if !ok {
				return b, ErrNotFound
			}
			if containerNode(n) || (n.Type == "audio" && op.Content != nil) {
				return b, ErrInvalid
			}
			if op.Name == nil && op.Content == nil && op.X == nil && op.Y == nil {
				return b, ErrInvalid
			}
			if op.Name != nil {
				n.Name = *op.Name
			}
			if op.Content != nil {
				if n.Type == "text" {
					n.Data.setPlainText(*op.Content)
				} else {
					n.Data.Prompt = *op.Content
					n.Data.PromptParts = nil
				}
			}
			if op.X != nil {
				n.Position.X = *op.X
			}
			if op.Y != nil {
				n.Position.Y = *op.Y
			}
			nodes[n.ID] = n
			updated[n.ID] = true
		case "connect_nodes":
			edge, err := compileAgentConnection(op, nodes, edges)
			if err != nil {
				return b, err
			}
			edges[edge.ID] = edge
			b.Edges.Create = append(b.Edges.Create, edge)
		default:
			return b, ErrInvalid
		}
	}
	if !finalizeAgentPositions(nodes, edges, created, ops) {
		return b, ErrInvalid
	}
	ids := []string{}
	for nodeID := range created {
		ids = append(ids, nodeID)
	}
	sort.Strings(ids)
	for _, nodeID := range ids {
		b.Nodes.Create = append(b.Nodes.Create, nodes[nodeID])
	}
	ids = nil
	for nodeID := range updated {
		if !created[nodeID] {
			ids = append(ids, nodeID)
		}
	}
	sort.Strings(ids)
	for _, nodeID := range ids {
		n := nodes[nodeID]
		name, position, data := n.Name, n.Position, n.Data
		b.Nodes.Update = append(b.Nodes.Update, NodeUpdate{ID: nodeID, Changes: NodeChanges{Name: &name, Position: &position, Data: &data}})
	}
	return b, nil
}

func compileAgentConnection(op AgentOp, nodes map[string]Node, edges map[string]Edge) (Edge, error) {
	if op.NodeID != "" || op.NodeType != "" || op.Name != nil || op.Content != nil || op.X != nil || op.Y != nil {
		return Edge{}, ErrInvalid
	}
	if !validID(op.ID) {
		return Edge{}, ErrInvalid
	}
	if _, exists := edges[op.ID]; exists {
		return Edge{}, ErrConflict
	}
	source, ok := nodes[op.Source]
	target, found := nodes[op.Target]
	if !ok || !found || source.ID == target.ID {
		return Edge{}, ErrNotFound
	}
	if target.Type == "text" {
		return Edge{}, ErrAgentTextInput
	}
	order := 0
	for _, edge := range edges {
		if edge.Target == target.ID {
			order = max(order, edge.Order+1)
		}
	}
	port := "reference-" + source.Type
	if source.Type == "text" {
		port = "prompt"
	}
	return Edge{
		ID: op.ID, Source: source.ID, Target: target.ID, SourcePort: source.Type, TargetPort: port, Order: order,
	}, nil
}
