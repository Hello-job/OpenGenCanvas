package canvas

import (
	"strings"
	"time"
)

// ScriptDocument is editable canvas content. Agent runs remain separate and only
// an explicit apply changes this document through the ordinary batch API. New
// script tasks also validate the frozen input and canonical result on that boundary.
type ScriptDocument struct {
	SchemaVersion int                 `json:"schemaVersion"`
	Revision      int64               `json:"revision"`
	Brief         string              `json:"brief"`
	Style         string              `json:"style"`
	Shots         []ScriptShot        `json:"shots"`
	Assets        []ScriptAsset       `json:"assets"`
	Draft         *ScriptDraftRequest `json:"draft,omitempty"`
}

type ScriptReferenceFrame struct {
	AssetID     string `json:"assetId"`
	ImageNodeID string `json:"imageNodeId,omitempty"`
}
type ScriptDialogueLine struct {
	ID           string `json:"id"`
	Kind         string `json:"kind"`
	Text         string `json:"text"`
	CharacterRef string `json:"characterRef,omitempty"`
}
type ScriptShot struct {
	SourceVideoNodeID     string                           `json:"sourceVideoNodeId,omitempty"`
	SourceStart           *float64                         `json:"sourceStart,omitempty"`
	SourceEnd             *float64                         `json:"sourceEnd,omitempty"`
	CharacterImages       map[string]*ScriptReferenceFrame `json:"characterImages,omitempty"`
	CharacterDescriptions map[string]string                `json:"characterDescriptions,omitempty"`
	Emotion               string                           `json:"emotion,omitempty"`
	BGM                   string                           `json:"bgm,omitempty"`
	SFX                   string                           `json:"sfx,omitempty"`
	ReferenceFrame        *ScriptReferenceFrame            `json:"referenceFrame,omitempty"`
	DialogueLines         []ScriptDialogueLine             `json:"dialogueLines,omitempty"`
	ImagePromptState      string                           `json:"imagePromptState,omitempty"`
	VideoPromptState      string                           `json:"videoPromptState,omitempty"`
	ID                    string                           `json:"id"`
	Duration              float64                          `json:"duration"`
	Description           string                           `json:"description"`
	ShotSize              string                           `json:"shotSize"`
	Lighting              string                           `json:"lighting"`
	Dialogue              string                           `json:"dialogue"`
	Sound                 string                           `json:"sound"`
	Camera                string                           `json:"camera"`
	AssetIDs              []string                         `json:"assetIds"`
	ImagePrompt           string                           `json:"imagePrompt"`
	VideoPrompt           string                           `json:"videoPrompt"`
	Composed              bool                             `json:"composed"`
}

type ScriptAsset struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Name        string `json:"name"`
	Description string `json:"description"`
	AssetID     string `json:"assetId,omitempty"`
	ImageNodeID string `json:"imageNodeId,omitempty"`
}

type ScriptDraftRequest struct {
	VideoUnderstanding string   `json:"videoUnderstanding,omitempty"`
	ProtocolVersion    int      `json:"protocolVersion,omitempty"`
	RequestID          string   `json:"requestId"`
	ModelID            string   `json:"modelId"`
	ModelRevision      string   `json:"modelRevision"`
	Text               string   `json:"text"`
	BaseRevision       int64    `json:"baseRevision"`
	Mode               *string  `json:"mode,omitempty"`
	ShotIDs            []string `json:"shotIds,omitempty"`
}

func scriptTextOK(value string, limit int) bool {
	return len([]rune(value)) <= limit && !strings.ContainsRune(value, 0)
}

func ScriptDocumentOK(doc *ScriptDocument) bool {
	if doc == nil || doc.SchemaVersion != 1 || doc.Revision < 1 || !scriptTextOK(doc.Brief, 8000) || !scriptTextOK(doc.Style, 2000) || len(doc.Shots) < 1 || len(doc.Shots) > 100 || doc.Assets == nil || len(doc.Assets) > 100 {
		return false
	}
	assets := map[string]bool{}
	characters := map[string]bool{}
	for _, asset := range doc.Assets {
		if !validID(asset.ID) || assets[asset.ID] || (asset.Kind != "character" && asset.Kind != "scene" && asset.Kind != "prop") || !nameOK(asset.Name) || !scriptTextOK(asset.Description, 4000) || (asset.AssetID != "" && !validID(asset.AssetID)) || (asset.ImageNodeID != "" && !validID(asset.ImageNodeID)) {
			return false
		}
		assets[asset.ID] = true
		if asset.Kind == "character" {
			characters[asset.ID] = true
		}
	}
	shots := map[string]bool{}
	for _, shot := range doc.Shots {
		if (shot.SourceStart == nil) != (shot.SourceEnd == nil) || (shot.SourceStart != nil && (!validID(shot.SourceVideoNodeID) || !finite(*shot.SourceStart, 36000) || !finite(*shot.SourceEnd, 36000) || *shot.SourceStart < 0 || *shot.SourceEnd <= *shot.SourceStart)) || (shot.SourceStart == nil && shot.SourceVideoNodeID != "") {
			return false
		}
		if len(shot.CharacterImages) > 100 {
			return false
		}
		for id, binding := range shot.CharacterImages {
			if !characters[id] {
				return false
			}
			if binding != nil && (!validID(binding.AssetID) || (binding.ImageNodeID != "" && !validID(binding.ImageNodeID))) {
				return false
			}
		}
		if len(shot.CharacterDescriptions) > 100 {
			return false
		}
		for id, description := range shot.CharacterDescriptions {
			if !characters[id] || !scriptTextOK(description, 4000) {
				return false
			}
		}

		if !scriptTextOK(shot.Emotion, 2000) || !scriptTextOK(shot.BGM, 2000) || !scriptTextOK(shot.SFX, 2000) || len(shot.DialogueLines) > 50 {
			return false
		}
		if f := shot.ReferenceFrame; f != nil && (!validID(f.AssetID) || (f.ImageNodeID != "" && !validID(f.ImageNodeID))) {
			return false
		}
		lineIDs := map[string]bool{}
		for _, line := range shot.DialogueLines {
			if !validID(line.ID) || lineIDs[line.ID] || (line.Kind != "speech" && line.Kind != "voiceover") || !scriptTextOK(line.Text, 2000) || (line.CharacterRef != "" && !characters[line.CharacterRef]) {
				return false
			}
			lineIDs[line.ID] = true
		}
		if !scriptPromptStateOK(shot.ImagePromptState) || !scriptPromptStateOK(shot.VideoPromptState) || !validID(shot.ID) || shots[shot.ID] || !finite(shot.Duration, 60) || shot.Duration < 1 || !scriptTextOK(shot.Description, 4000) || !scriptTextOK(shot.ShotSize, 100) || !scriptTextOK(shot.Lighting, 2000) || !scriptTextOK(shot.Dialogue, 2000) || !scriptTextOK(shot.Sound, 2000) || !scriptTextOK(shot.Camera, 2000) || !scriptTextOK(shot.ImagePrompt, 8000) || !scriptTextOK(shot.VideoPrompt, 8000) || shot.AssetIDs == nil || len(shot.AssetIDs) > 20 {
			return false
		}
		if shot.Composed && (strings.TrimSpace(shot.ImagePrompt) == "" || strings.TrimSpace(shot.VideoPrompt) == "") {
			return false
		}
		refs := map[string]bool{}
		for _, id := range shot.AssetIDs {
			if !assets[id] || refs[id] {
				return false
			}
			refs[id] = true
		}
		shots[shot.ID] = true
	}
	if draft := doc.Draft; draft != nil {
		if draft.VideoUnderstanding != "" && draft.VideoUnderstanding != "native" && draft.VideoUnderstanding != "frames" {
			return false
		}
		if (draft.ProtocolVersion != 0 && draft.ProtocolVersion != 2) || !validID(draft.RequestID) || !validID(draft.ModelID) || strings.TrimSpace(draft.ModelRevision) == "" || !scriptTextOK(draft.ModelRevision, 100) || strings.TrimSpace(draft.Text) == "" || len(draft.Text) > 32768 || strings.ContainsRune(draft.Text, 0) || draft.BaseRevision < 1 || draft.BaseRevision > doc.Revision {
			return false
		}
		mode := "full"
		if draft.Mode != nil {
			mode = *draft.Mode
		}
		switch mode {
		case "full", "assets":
			if draft.ShotIDs != nil {
				return false
			}
		case "prompts":
			if len(draft.ShotIDs) < 1 || len(draft.ShotIDs) > 20 {
				return false
			}
			targets := map[string]bool{}
			for _, id := range draft.ShotIDs {
				if !shots[id] || targets[id] {
					return false
				}
				targets[id] = true
			}
		default:
			return false
		}
	}
	return true
}

func scriptDataOK(node Node) bool {
	d := node.Data
	if node.Type != "script" {
		return d.Script == nil && d.ScriptView == nil
	}
	return ScriptDocumentOK(d.Script) && scriptViewOK(d.ScriptView) && d.Text == "" && d.Prompt == "" && d.PromptParts == nil && d.Generation == nil && d.AssetID == "" && node.TaskID == "" && d.Director == nil && d.Audio == nil && d.LayerComposition == nil && d.ImageOperation == nil && d.OutputSelection == nil && d.Group == nil && d.Storyboard == nil && d.Repaint == nil
}

func scriptNodeLinksOK(node Node, nodes map[string]Node) bool {
	if node.Data.Script == nil {
		return true
	}
	for _, shot := range node.Data.Script.Shots {
		for _, binding := range shot.CharacterImages {
			if binding != nil {
				if linked, exists := nodes[binding.ImageNodeID]; exists && linked.Type != "image" {
					return false
				}
			}
		}

		if f := shot.ReferenceFrame; f != nil {
			if linked, exists := nodes[f.ImageNodeID]; exists && linked.Type != "image" {
				return false
			}
		}
	}
	if v := node.Data.ScriptView; v != nil {
		for _, version := range v.MediaVersions {
			if linked, exists := nodes[version.NodeID]; exists && linked.Type != version.Kind {
				return false
			}
		}
	}

	for _, asset := range node.Data.Script.Assets {
		// A deleted image may leave a historical link. Resolve only this graph;
		// looking up arbitrary IDs in other canvases would disclose their content.
		if linked, exists := nodes[asset.ImageNodeID]; exists && linked.Type != "image" {
			return false
		}
	}
	return true
}

func scriptPromptStateOK(value string) bool {
	return value == "" || value == "none" || value == "synced" || value == "stale" || value == "generating"
}

type ScriptGenerator struct {
	VideoUnderstanding string             `json:"videoUnderstanding,omitempty"`
	Image              *Generation        `json:"image,omitempty"`
	Video              *Generation        `json:"video,omitempty"`
	TextModelID        string             `json:"textModelId,omitempty"`
	TextModelRevision  string             `json:"textModelRevision,omitempty"`
	Style              *string            `json:"style,omitempty"`
	InputExpanded      bool               `json:"inputExpanded,omitempty"`
	InputHeight        *float64           `json:"inputHeight,omitempty"`
	Durations          map[string]float64 `json:"durations,omitempty"`
	ImageVersionIDs    map[string]string  `json:"imageVersionIds,omitempty"`
}
type ScriptMediaVersion struct {
	ID                   string `json:"id"`
	ShotID               string `json:"shotId"`
	Kind                 string `json:"kind"`
	NodeID               string `json:"nodeId"`
	AssetID              string `json:"assetId"`
	CreatedAt            string `json:"createdAt"`
	SourceImageVersionID string `json:"sourceImageVersionId,omitempty"`
}
type ScriptActiveVersion struct {
	ShotID         string `json:"shotId"`
	ImageVersionID string `json:"imageVersionId,omitempty"`
	VideoVersionID string `json:"videoVersionId,omitempty"`
}
type ScriptOutputBinding struct {
	NodeID               string `json:"nodeId"`
	ShotID               string `json:"shotId"`
	Kind                 string `json:"kind"`
	SourceImageVersionID string `json:"sourceImageVersionId,omitempty"`
}
type ScriptPromptBatchChunk struct {
	RequestID string   `json:"requestId"`
	ShotIDs   []string `json:"shotIds"`
	Status    string   `json:"status"`
	TaskID    string   `json:"taskId,omitempty"`
	Error     string   `json:"error,omitempty"`
}
type ScriptPromptBatch struct {
	ID            string                   `json:"id"`
	ModelID       string                   `json:"modelId"`
	ModelRevision string                   `json:"modelRevision"`
	ShotIDs       []string                 `json:"shotIds"`
	Chunks        []ScriptPromptBatchChunk `json:"chunks"`
	CreatedAt     string                   `json:"createdAt"`
}
type ScriptView struct {
	OutputBindings []ScriptOutputBinding `json:"outputBindings,omitempty"`
	PromptBatch    *ScriptPromptBatch    `json:"promptBatch,omitempty"`
	RowColors      map[string]string     `json:"rowColors,omitempty"`
	Generator      *ScriptGenerator      `json:"generator,omitempty"`
	MediaVersions  []ScriptMediaVersion  `json:"mediaVersions,omitempty"`
	ActiveVersions []ScriptActiveVersion `json:"activeVersions,omitempty"`
	Mode           string                `json:"mode"`
	HiddenColumns  []string              `json:"hiddenColumns"`
	Filters        []ScriptTableFilter   `json:"filters"`
}
type ScriptTableFilter struct {
	Field    string `json:"field"`
	Operator string `json:"operator"`
	Value    string `json:"value"`
}

func scriptViewOK(view *ScriptView) bool {
	if view == nil {
		return true
	}
	if !scriptPromptBatchOK(view.PromptBatch) || len(view.OutputBindings) > 300 {
		return false
	}
	bindings := map[string]bool{}
	for _, b := range view.OutputBindings {
		if !validID(b.NodeID) || !validID(b.ShotID) || (b.Kind != "image" && b.Kind != "video") || bindings[b.NodeID] || (b.SourceImageVersionID != "" && (b.Kind != "video" || !validID(b.SourceImageVersionID))) {
			return false
		}
		bindings[b.NodeID] = true
	}
	if len(view.RowColors) > 100 {
		return false
	}
	colors := map[string]bool{"#f87171": true, "#fbbf24": true, "#34d399": true, "#38bdf8": true, "#a3a3a3": true}
	for id, color := range view.RowColors {
		if !validID(id) || !colors[color] {
			return false
		}
	}
	if !scriptGeneratorOK(view.Generator) || !scriptVersionsOK(view) {
		return false
	}
	if (view.Mode != "script" && view.Mode != "creative") || view.HiddenColumns == nil || view.Filters == nil || len(view.HiddenColumns) > 16 || len(view.Filters) > 12 {
		return false
	}
	keys := map[string]bool{"emotion": true, "referenceFrame": true, "bgm": true, "sfx": true, "duration": true, "description": true, "characters": true, "scene": true, "prop": true, "shotSize": true, "lighting": true, "dialogue": true, "sound": true, "camera": true, "imagePrompt": true, "videoPrompt": true}
	seen := map[string]bool{}
	for _, key := range view.HiddenColumns {
		if !keys[key] || seen[key] {
			return false
		}
		seen[key] = true
	}
	for _, filter := range view.Filters {
		if !keys[filter.Field] || !scriptTextOK(filter.Value, 500) || (filter.Operator != "contains" && filter.Operator != "equals" && filter.Operator != "gt" && filter.Operator != "lt") {
			return false
		}
	}
	return true
}

func scriptGeneratorOK(g *ScriptGenerator) bool {
	if g == nil {
		return true
	}
	if g.VideoUnderstanding != "" && g.VideoUnderstanding != "native" && g.VideoUnderstanding != "frames" {
		return false
	}
	if !generationOK(g.Image) || !generationOK(g.Video) || (g.TextModelID != "" && !validID(g.TextModelID)) || !scriptTextOK(g.TextModelRevision, 150) || (g.Style != nil && !scriptTextOK(*g.Style, 2000)) || len(g.Durations) > 100 || len(g.ImageVersionIDs) > 100 {
		return false
	}
	if g.InputHeight != nil && (!finite(*g.InputHeight, 600) || *g.InputHeight < 120) {
		return false
	}
	for id, v := range g.Durations {
		if !validID(id) || !finite(v, 60) || v < 1 {
			return false
		}
	}
	for id, v := range g.ImageVersionIDs {
		if !validID(id) || !validID(v) {
			return false
		}
	}
	return true
}
func scriptVersionsOK(v *ScriptView) bool {
	if len(v.MediaVersions) > 300 || len(v.ActiveVersions) > 100 {
		return false
	}
	versions := map[string]bool{}
	for _, item := range v.MediaVersions {
		key := item.ShotID + ":" + item.Kind + ":" + item.ID
		if !validID(item.ID) || item.ID != item.AssetID || !validID(item.ShotID) || !validID(item.NodeID) || (item.Kind != "image" && item.Kind != "video") || versions[key] {
			return false
		}
		if _, e := time.Parse(time.RFC3339Nano, item.CreatedAt); e != nil {
			return false
		}
		if item.SourceImageVersionID != "" && (item.Kind != "video" || !validID(item.SourceImageVersionID)) {
			return false
		}
		versions[key] = true
	}
	seen := map[string]bool{}
	for _, item := range v.ActiveVersions {
		if !validID(item.ShotID) || seen[item.ShotID] || (item.ImageVersionID != "" && !versions[item.ShotID+":image:"+item.ImageVersionID]) || (item.VideoVersionID != "" && !versions[item.ShotID+":video:"+item.VideoVersionID]) {
			return false
		}
		seen[item.ShotID] = true
	}
	return true
}

func scriptPromptBatchOK(plan *ScriptPromptBatch) bool {
	if plan == nil {
		return true
	}
	if !validID(plan.ID) || !validID(plan.ModelID) || plan.ModelRevision == "" || !scriptTextOK(plan.ModelRevision, 150) || len(plan.ShotIDs) < 1 || len(plan.ShotIDs) > 100 || len(plan.Chunks) < 1 || len(plan.Chunks) > 5 {
		return false
	}
	if _, e := time.Parse(time.RFC3339Nano, plan.CreatedAt); e != nil {
		return false
	}
	ids, requests := map[string]bool{}, map[string]bool{}
	position := 0
	for _, chunk := range plan.Chunks {
		if !validID(chunk.RequestID) || requests[chunk.RequestID] || len(chunk.ShotIDs) < 1 || len(chunk.ShotIDs) > 20 || (chunk.TaskID != "" && !validID(chunk.TaskID)) || !scriptTextOK(chunk.Error, 1000) {
			return false
		}
		switch chunk.Status {
		case "pending", "submitted", "applied", "failed", "unknown":
		default:
			return false
		}
		requests[chunk.RequestID] = true
		for _, id := range chunk.ShotIDs {
			if !validID(id) || ids[id] || position >= len(plan.ShotIDs) || plan.ShotIDs[position] != id {
				return false
			}
			ids[id] = true
			position++
		}
	}
	return position == len(plan.ShotIDs)
}
