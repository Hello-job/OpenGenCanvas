package canvas

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
)

func (p PromptPart) MarshalJSON() ([]byte, error) {
	if p.Type == "text" {
		return json.Marshal(struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}{p.Type, p.Text})
	}
	type plain PromptPart
	return json.Marshal(plain(p))
}

// Parts contain node identities, never URLs or HTML. Edges are the authority for
// resource order; prompt remains a checked projection for legacy API consumers.
func promptPartsOK(node Node, nodes map[string]Node, edges map[string]Edge) bool {
	parts := node.Data.PromptParts
	if parts == nil {
		return true
	}
	if len(parts) > 10000 || (node.Type != "image" && node.Type != "video" && node.Type != "audio") {
		return false
	}
	incoming := []Edge{}
	for _, edge := range edges {
		if edge.Target == node.ID && edge.TargetPort != "source-media" {
			incoming = append(incoming, edge)
		}
	}
	sort.Slice(incoming, func(i, j int) bool { return incoming[i].Order < incoming[j].Order })
	indices := map[string]map[string]int{"image": {}, "video": {}}
	labels := map[string]string{}
	for _, edge := range incoming {
		source := nodes[edge.Source]
		if source.Type != "image" && source.Type != "video" {
			continue
		}
		if source.Type == "video" && node.Type != "video" {
			continue
		}
		if source.Data.AssetID == "" {
			continue
		}
		byAsset := indices[source.Type]
		index, ok := byAsset[source.Data.AssetID]
		if !ok {
			index = len(byAsset) + 1
			byAsset[source.Data.AssetID] = index
		}
		labels[source.ID] = fmt.Sprintf("[%s %d]", source.Type, index)
	}
	var prompt strings.Builder
	for _, part := range parts {
		switch part.Type {
		case "text":
			if part.NodeID != "" {
				return false
			}
			prompt.WriteString(part.Text)
		case "reference":
			label, ok := labels[part.NodeID]
			if !ok || !validID(part.NodeID) || part.Text != "" || node.Data.Repaint != nil {
				return false
			}
			prompt.WriteString(label)
		default:
			return false
		}
		if prompt.Len() > 400000 {
			return false
		}
	}
	return prompt.String() == node.Data.Prompt
}
