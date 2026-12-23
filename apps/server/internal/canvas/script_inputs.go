package canvas

import (
	"fmt"
	"sort"
	"strings"

	"gorm.io/gorm"
)

const ScriptVideoFrames = 8

type ScriptMediaReference struct {
	NodeID  string `json:"nodeId"`
	Kind    string `json:"kind"`
	AssetID string `json:"assetId"`
	Name    string `json:"name"`
}

// ScriptInputContext authorizes and locks the canonical script before resolving
// same-canvas input edges. The creative brief is frozen separately from the
// editable document, which remains the exact result-application base.
func (s *Service) ScriptInputContext(tx *gorm.DB, user, canvasID, nodeID string, revision, scriptRevision int64, access Access, includeReferences bool) (*ScriptDocument, string, []ScriptMediaReference, error) {
	doc, err := s.ScriptInput(tx, user, canvasID, nodeID, revision, scriptRevision, access)
	if err != nil {
		return nil, "", nil, err
	}
	if !includeReferences {
		return doc, "", nil, nil
	}
	nodes, edges, err := readGraph(tx, canvasID)
	if err != nil {
		return nil, "", nil, err
	}
	brief, media, err := scriptInputs(doc.Brief, nodeID, nodes, edges)
	for _, ref := range media {
		table := "image_assets"
		if ref.Kind == "video" {
			table = "video_assets"
		}
		var count int64
		if e := tx.Table(table).Where("id=? AND user_id=?", ref.AssetID, user).Count(&count).Error; e != nil {
			return nil, "", nil, e
		}
		if count != 1 {
			return nil, "", nil, ErrNotFound
		}
	}
	return doc, brief, media, err
}

func scriptInputBrief(brief, nodeID string, nodes map[string]Node, edges map[string]Edge) (string, error) {
	value, _, err := scriptInputs(brief, nodeID, nodes, edges)
	return value, err
}
func scriptInputs(brief, nodeID string, nodes map[string]Node, edges map[string]Edge) (string, []ScriptMediaReference, error) {
	incoming := []Edge{}
	for _, edge := range edges {
		if edge.Target == nodeID {
			incoming = append(incoming, edge)
		}
	}
	sort.Slice(incoming, func(i, j int) bool { return incoming[i].Order < incoming[j].Order })
	parts := []string{}
	if value := strings.TrimSpace(brief); value != "" {
		parts = append(parts, value)
	}
	count := 0
	media := []ScriptMediaReference{}
	videos, pixels := 0, 0
	for _, edge := range incoming {
		source, ok := nodes[edge.Source]
		if !ok {
			return "", nil, ErrInvalid
		}
		if source.Type == "image" || source.Type == "video" {
			if source.Data.AssetID == "" || source.Data.LayerComposition != nil || edge.SourcePort != source.Type || edge.TargetPort != "reference-"+source.Type {
				return "", nil, ErrInvalid
			}
			media = append(media, ScriptMediaReference{NodeID: source.ID, Kind: source.Type, AssetID: source.Data.AssetID, Name: source.Name})
			pixels++
			if source.Type == "video" {
				videos++
			}
			parts = append(parts, fmt.Sprintf("参考%s %d（%s）[node:%s asset:%s]", source.Type, len(media), source.Name, source.ID, source.Data.AssetID))
			continue
		}
		if source.Type != "text" || edge.SourcePort != "text" || edge.TargetPort != "prompt" {
			return "", nil, ErrInvalid
		}
		if text := strings.TrimSpace(source.Data.Text); text != "" {
			count++
			parts = append(parts, fmt.Sprintf("参考文本 %d（%s）\n%s", count, source.Name, text))
		}
	}
	result := strings.Join(parts, "\n\n")
	if result == "" || !scriptTextOK(result, 8000) || pixels > 32 || videos > 2 {
		return "", nil, ErrInvalid
	}
	return result, media, nil
}

func scriptResultInputCurrent(result ScriptResult, node Node, nodes map[string]Node, edges map[string]Edge) error {
	if result.InputBrief == "" {
		return nil // Runs accepted before reference inputs retain their original base contract.
	}
	if node.Data.Script == nil {
		return ErrConflict
	}
	brief, err := scriptInputBrief(node.Data.Script.Brief, node.ID, nodes, edges)
	if err != nil || brief != result.InputBrief {
		return ErrConflict
	}
	return nil
}
