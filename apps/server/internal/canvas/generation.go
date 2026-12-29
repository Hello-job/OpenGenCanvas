package canvas

import (
	"sort"
	"strings"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/imagetools"
)

type ExecutionInput struct {
	NodePrompt                             string
	RepaintUserPrompt                      string
	ImageRecipe                            *imagetools.Recipe
	VoiceID                                string
	ModelID, TemplateRevision, Prompt      string
	Kind                                   string
	AudioMode                              string
	Parameters                             map[string]any
	InputAssetIDs                          []string
	InputVideoAssetIDs                     []string
	InputAudioAssetIDs                     []string
	VideoMode, VideoEffectID, DraftAssetID string
	Repaint                                *RepaintInput
	ImageOperation                         *ImageOperation
	legacyCinemaPrompt                     string
}

func (input ExecutionInput) MatchesPrompt(prompt string) bool {
	return input.Prompt == prompt ||
		input.legacyCinemaPrompt != "" && input.legacyCinemaPrompt == prompt
}

// Execution locks the same canvas boundary as batch saves before reading the persisted graph.
func (s *Service) Execution(tx *gorm.DB, user, id, nodeID string, revision int64, access Access) (ExecutionInput, error) {
	var result ExecutionInput
	row, e := lockCanvas(tx, user, id, true)
	if e != nil {
		return result, e
	}
	if e = checkAccess(tx, user, id, access); e != nil {
		return result, e
	}
	if !teamCanvas(row) && row.Revision != revision || revision > row.Revision {
		return result, ErrConflict
	}
	if teamCanvas(row) {
		if e = checkNodeLocks(tx, user, id, access, []string{nodeID}); e != nil {
			return result, e
		}
		var version entityVersion
		if e = tx.First(&version, "canvas_id=? AND kind='node' AND entity_id=? AND NOT deleted", id, nodeID).Error; e != nil {
			return result, lookupError(e)
		}
		if access.Collaboration.Nodes[nodeID] != version.Version {
			return result, ErrConflict
		}
	}
	nodes, edges, e := readGraph(tx, id)
	if e != nil {
		return result, e
	}
	if teamCanvas(row) {
		for _, edge := range edges {
			if edge.Target == nodeID {
				if access.Collaboration.Edges[edge.ID] != edge.Version || access.Collaboration.Nodes[edge.Source] != nodes[edge.Source].Version {
					return result, ErrConflict
				}
			}
		}
	}
	node, ok := nodes[nodeID]
	if !ok {
		return result, ErrNotFound
	}
	if (node.Type != "image" && node.Type != "video" && node.Type != "audio") || node.Data.Generation == nil || node.Data.LayerComposition != nil {
		return result, ErrInvalid
	}
	g := node.Data.Generation
	result = ExecutionInput{
		NodePrompt:  node.Data.Prompt,
		ImageRecipe: node.Data.ImageRecipe, Kind: node.Type, ModelID: g.ModelID, TemplateRevision: g.TemplateRevision,
		Parameters: g.Parameters, InputAssetIDs: []string{}, InputVideoAssetIDs: []string{},
	}
	if a := node.Data.Authoring; node.Type == "video" && a != nil && a.VideoMode != "auto" {
		result.VideoMode = a.VideoMode
	}
	if node.Type == "audio" {
		if node.Data.Audio == nil {
			return result, ErrInvalid
		}
		result.AudioMode = node.Data.Audio.Mode
		result.VoiceID = node.Data.Audio.VoiceID
	}
	if node.Data.Repaint != nil {
		return repaintExecution(node, result)
	}
	if node.Data.ImageOperation != nil {
		return imageOperationExecution(node, result, nodes, edges)
	}
	return connectedInputs(result, node, nodes, edges)
}

func connectedInputs(
	result ExecutionInput,
	node Node,
	nodes map[string]Node,
	edges map[string]Edge,
) (ExecutionInput, error) {
	incoming := generationInputs(node.ID, edges)
	text := []string{}
	seen := map[string]bool{}
	for _, edge := range incoming {
		source := nodes[edge.Source]
		if result.VideoMode == "final" && (len(incoming) != 1 || source.Type != "video" || source.Data.AssetID == "") {
			return result, ErrInvalid
		}
		if source.Data.LayerComposition != nil {
			return result, ErrInvalid
		}
		if source.Data.ImageStyle != nil {
			if err := result.connectStyle(source.Data.ImageStyle); err != nil {
				return result, err
			}
		} else if source.Type == "text" {
			if err := result.connectVideoEffect(source.Data.Authoring); err != nil {
				return result, err
			}
			if value := strings.TrimSpace(source.Data.Text); value != "" {
				text = append(text, value)
			}
		} else if !result.connectMedia(source, seen) {
			return result, ErrInvalid
		}

	}
	if value := strings.TrimSpace(node.Data.Prompt); value != "" {
		text = append(text, value)
	}
	text = append(text, node.Data.CinemaLook.directions()...)
	if visual := node.Data.CinemaLook.styleDirection(); visual != "" {
		// Older canvas clients submit the preset label without the expanded description.
		result.legacyCinemaPrompt = result.ImageRecipe.Mark(strings.Join(text, "\n\n"))
		text[len(text)-1] += "。" + visual
	}
	result.Prompt = result.ImageRecipe.Mark(strings.Join(text, "\n\n"))
	return result, nil
}
func (result *ExecutionInput) connectMedia(source Node, seen map[string]bool) bool {
	asset := source.Data.AssetID
	videoReference := (source.Type == "video" || source.Type == "audio") && result.Kind == "video"
	if asset == "" || (source.Type != "image" && !videoReference) {
		return false
	}
	key := source.Type + ":" + asset
	if seen[key] {
		return true
	}
	seen[key] = true
	if source.Type == "image" {
		result.InputAssetIDs = append(result.InputAssetIDs, asset)
	} else if source.Type == "audio" {
		result.InputAudioAssetIDs = append(result.InputAudioAssetIDs, asset)
	} else if result.VideoMode == "final" {
		result.DraftAssetID = asset
	} else {
		result.InputVideoAssetIDs = append(result.InputVideoAssetIDs, asset)
	}
	return true
}
func (result *ExecutionInput) connectStyle(style *imagetools.Style) error {
	if result.Kind != "image" || result.ImageRecipe != nil && result.ImageRecipe.Style != nil {
		return ErrInvalid
	}
	recipe := imagetools.Recipe{ID: "custom"}
	if result.ImageRecipe != nil {
		recipe = *result.ImageRecipe
	}
	recipe.Style = style
	result.ImageRecipe = &recipe
	return nil
}

func (s *Service) BindTask(tx *gorm.DB, id, nodeID, taskID string) error {
	r := tx.Model(&nodeRow{}).Where("canvas_id = ? AND id = ?", id, nodeID).UpdateColumn("last_task_id", taskID)
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrNotFound
	}
	var row Summary
	if e := tx.First(&row, "id=?", id).Error; e != nil {
		return e
	}
	if teamCanvas(row) {
		if _, e := bumpEntity(tx, id, "node", nodeID, false); e != nil {
			return e
		}
		row.Revision++
		if e := tx.Save(&row).Error; e != nil {
			return e
		}
		nodes, _, e := readGraph(tx, id)
		if e != nil {
			return e
		}
		result := BatchResult{Canvas: row, Viewport: viewport(row), Nodes: NodeResult{Created: []Node{}, Updated: []Node{nodes[nodeID]}, Deleted: []string{}}, Edges: EdgeResult{Created: []Edge{}, Updated: []Edge{}, Deleted: []string{}}}
		if e = recordCanvasEvent(tx, result); e != nil {
			return e
		}
	}
	return nil
}

// AgentPlan identifies already-saved output nodes. Worker execution never creates nodes.
type AgentPlan struct {
	CanvasID        string   `json:"canvasId"`
	CanvasRevision  int64    `json:"canvasRevision"`
	SessionID       string   `json:"sessionId"`
	LeaseGeneration int64    `json:"leaseGeneration"`
	SourceNodeID    string   `json:"sourceNodeId"`
	NodeIDs         []string `json:"nodeIds"`
}

// ValidateAgentPlan runs inside the Agent accepting transaction under the same canvas lock
// as edits and generation. Output nodes must be pristine and reference the selected asset.
func (s *Service) ValidateAgentPlan(tx *gorm.DB, user string, plan AgentPlan, assetID, modelID, revision string) error {
	if err := s.PersonalContext(tx, user, plan.CanvasID); err != nil {
		return err
	}

	row, err := lockCanvas(tx, user, plan.CanvasID, true)
	if err != nil {
		return err
	}
	if err = checkAccess(tx, user, plan.CanvasID, Access{SessionID: plan.SessionID, Generation: plan.LeaseGeneration}); err != nil {
		return err
	}
	if row.Revision != plan.CanvasRevision {
		return ErrConflict
	}
	if len(plan.NodeIDs) < 1 || len(plan.NodeIDs) > 4 {
		return ErrInvalid
	}
	nodes, edges, err := readGraph(tx, plan.CanvasID)
	if err != nil {
		return err
	}
	source, ok := nodes[plan.SourceNodeID]
	if !ok || source.Type != "image" || source.Data.AssetID != assetID {
		return ErrInvalid
	}
	seen := map[string]bool{}
	for _, id := range plan.NodeIDs {
		node, exists := nodes[id]
		if !exists || seen[id] || node.Type != "image" || node.Data.Prompt != "" || node.Data.AssetID != "" || node.TaskID != "" || node.Data.Generation == nil || node.Data.Generation.ModelID != modelID || node.Data.Generation.TemplateRevision != revision {
			return ErrInvalid
		}
		seen[id] = true
		count := 0
		for _, edge := range edges {
			if edge.Target == id {
				count++
				if edge.Source != plan.SourceNodeID || edge.TargetPort != "reference-image" {
					return ErrInvalid
				}
			}
		}
		if count != 1 {
			return ErrInvalid
		}
	}
	return nil
}

func (result *ExecutionInput) connectVideoEffect(a *Authoring) error {
	if a == nil || a.VideoEffectID == "" {
		return nil
	}
	if result.Kind != "video" || result.VideoEffectID != "" {
		return ErrInvalid
	}
	result.VideoEffectID = a.VideoEffectID
	return nil
}

func generationInputs(nodeID string, edges map[string]Edge) []Edge {
	incoming := []Edge{}
	for _, edge := range edges {
		if edge.Target == nodeID && edge.TargetPort != "source-media" {
			incoming = append(incoming, edge)
		}
	}
	sort.Slice(incoming, func(i, j int) bool { return incoming[i].Order < incoming[j].Order })
	return incoming
}
