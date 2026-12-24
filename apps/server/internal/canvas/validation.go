package canvas

import (
	"encoding/hex"
	"encoding/json"
	"math"
	"strings"
)

func validID(v string) bool {
	if len(v) != 36 || v[8] != '-' || v[13] != '-' || v[18] != '-' || v[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(v, "-", ""))
	return e == nil
}
func finite(v float64, limit float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && math.Abs(v) <= limit
}
func nameOK(s string) bool {
	return strings.TrimSpace(s) != "" && len([]rune(s)) <= 200 && !strings.ContainsRune(s, 0)
}
func viewportOK(v Viewport) bool {
	return finite(v.X, 1e7) && finite(v.Y, 1e7) && finite(v.Zoom, 8) && v.Zoom >= .1
}
func parametersOK(p map[string]any) bool {
	if p == nil || len(p) > 50 {
		return false
	}
	for key, v := range p {
		if len(key) == 0 || len(key) > 64 {
			return false
		}
		switch n := v.(type) {
		case string:
			if len(n) > 16384 {
				return false
			}
		case bool:
		case float64:
			if !finite(n, 1e12) {
				return false
			}
		default:
			return false
		}
	}
	return true
}
func containerNode(n Node) bool { return n.Type == "group" || n.Type == "storyboard" }
func nodeOK(n Node) bool {
	sizeLimit := 4096.0
	if containerNode(n) {
		sizeLimit = 32768
	}

	if !validID(n.ID) || !nameOK(n.Name) || n.SchemaVersion != 1 || !finite(n.Position.X, 1e7) || !finite(n.Position.Y, 1e7) || n.Size.Width < 32 || n.Size.Height < 32 || !finite(n.Size.Width, sizeLimit) || !finite(n.Size.Height, sizeLimit) || n.ZIndex < 0 || n.ZIndex > 100000 {
		return false
	}
	if n.Type != "text" && n.Type != "image" && n.Type != "video" && n.Type != "audio" && n.Type != "director" && n.Type != "script" && !containerNode(n) {
		return false
	}
	if len([]rune(n.Data.Text)) > 100000 || len([]rune(n.Data.Prompt)) > 100000 {
		return false
	}
	if n.Type == "text" && (n.Data.Prompt != "" || n.Data.Generation != nil || n.Data.AssetID != "" || n.TaskID != "") {
		return false
	}
	if n.Type != "text" && n.Data.Text != "" {
		return false
	}
	if n.Data.AssetID != "" && ((n.Type != "image" && n.Type != "video" && n.Type != "audio") || !validID(n.Data.AssetID)) {
		return false
	}
	if n.TaskID != "" && ((n.Type != "image" && n.Type != "video" && n.Type != "audio") || !validID(n.TaskID)) {
		return false
	}
	if !authoringOK(n) || !validImageDraft(n) || !n.Data.CinemaLook.valid(n) {
		return false
	}
	if doc := n.Data.LayerComposition; doc != nil && (n.Type != "image" || !LayerCompositionOK(doc)) {
		return false
	}
	if op := n.Data.ImageOperation; op != nil {
		if n.Type != "image" || n.Data.Repaint != nil || !ImageOperationOK(op) {
			return false
		}
	}
	if selected := n.Data.OutputSelection; selected != nil {
		if (n.Type != "image" && n.Type != "audio" && n.Type != "video") || !validID(selected.TaskID) ||
			!validID(selected.AssetID) ||
			selected.AssetID != n.Data.AssetID ||
			(selected.BaseTaskID != "" && !validID(selected.BaseTaskID)) ||
			(n.Type == "video" && selected.BaseTaskID == "") {
			return false
		}
	}
	if !textDataOK(n) || !scriptDataOK(n) || !directorDataOK(n) || !audioDataOK(n) || !generationOK(n.Data.Generation) {
		return false
	}
	if !groupDataOK(n) {
		return false
	}
	raw, e := json.Marshal(n.Data)
	return e == nil && len(raw) <= 128*1024 && n.Result == nil && len(n.LayerAssets) == 0 && len(n.DirectorAssets) == 0 && len(n.DirectorModels) == 0 && n.ScriptAssets == nil
}
func validImageDraft(n Node) bool {
	if r := n.Data.Repaint; r != nil {
		if n.Type != "image" || !validID(r.SourceAssetID) || !validID(r.InputAssetID) || r.SourceAssetID == r.InputAssetID {
			return false
		}
	}
	return imageExtrasOK(n) && imageRecipeOK(n)
}

func validateGraph(nodes map[string]Node, edges map[string]Edge) bool {
	if !groupMembersOK(nodes) {
		return false
	}
	if len(nodes) > 1000 || len(edges) > 4000 {
		return false
	}
	degree := map[string]int{}
	adj := map[string][]string{}
	pairs := map[string]bool{}
	orders := map[string]bool{}
	for id, n := range nodes {
		if !nodeOK(n) || !promptPartsOK(n, nodes, edges) || !scriptNodeLinksOK(n, nodes) {
			return false
		}
		degree[id] = 0
	}
	for _, e := range edges {
		source, ok := nodes[e.Source]
		target, exists := nodes[e.Target]
		pair := e.Source + ":" + e.Target
		order := e.Target + ":" + string(rune(e.Order))
		allowed, panorama := validEdgePorts(e, source, target)
		if !allowed || !ok || !exists || !validID(e.ID) || containerNode(source) || containerNode(target) ||
			e.Source == e.Target || e.Order < 0 || e.Order >= 4000 || pairs[pair] || orders[order] {
			return false
		}
		pairs[pair] = true
		orders[order] = true
		if panorama && degree[e.Target] > 0 {
			return false
		}
		degree[e.Target]++
		adj[e.Source] = append(adj[e.Source], e.Target)
	}
	queue := []string{}
	for id, d := range degree {
		if d == 0 {
			queue = append(queue, id)
		}
	}
	visited := 0
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		visited++
		for _, target := range adj[id] {
			degree[target]--
			if degree[target] == 0 {
				queue = append(queue, target)
			}
		}
	}
	return visited == len(nodes)
}

func validEdgePorts(e Edge, source, target Node) (bool, bool) {
	if source.Type == "script" || target.Type == "script" && (source.Type != "text" && source.Type != "image" && source.Type != "video" && source.Type != "audio") {
		return false, false
	}
	role := "reference-" + source.Type
	if source.Type == "text" {
		role = "prompt"
	}
	derived := e.TargetPort == "source-media" && (source.Type == "director" || source.Type == "video" || source.Type == "image" && target.Type == "image" || source.Type == "audio" && target.Type == "audio") && (target.Type == "video" || target.Type == "image" || target.Type == "audio")
	panorama := target.Type == "director" && source.Type == "image" && e.TargetPort == "panorama"
	analysis := e.TargetPort == "source-media" && source.Type == "image" && target.Type == "text" &&
		target.Data.ImageAnalysis != nil &&
		target.Data.ImageAnalysis.SourceNodeID == source.ID
	if target.Type == "director" && !panorama || source.Type == "director" && !derived {
		return false, false
	}
	if source.Type == "audio" && !derived && target.Type != "script" && target.Type != "video" ||
		target.Type == "audio" && !derived && source.Type != "text" {
		return false, false
	}
	aiText := target.Data.Authoring != nil && target.Data.Authoring.Instruction != nil
	return (target.Type != "text" || analysis || aiText) && e.SourcePort == source.Type &&
		(derived || analysis || panorama || e.TargetPort == role), panorama
}

func generationOK(g *Generation) bool {
	if g != nil {
		if !validID(g.ModelID) || g.TemplateRevision == "" || len(g.TemplateRevision) > 150 || !parametersOK(g.Parameters) || g.Drafts == nil || len(g.Drafts) > 50 {
			return false
		}
		for id, p := range g.Drafts {
			if !validID(id) || !parametersOK(p) {
				return false
			}
		}
	}

	return true
}

func authoringOK(n Node) bool {
	a := n.Data.Authoring
	if a == nil {
		return true
	}
	if !timelineOK(n.Type, a.Timeline) {
		return false
	}
	if a.Instruction != nil && (n.Type != "text" || len([]rune(*a.Instruction)) > 12000) ||
		a.TextModelID != "" && (a.Instruction == nil || len(a.TextModelID) > 160) ||
		a.MutedTaskID != "" && (!validID(a.MutedTaskID) ||
			(n.Type != "image" && n.Type != "audio" && n.Type != "video")) ||
		a.VideoEffectID != "" && (n.Type != "text" || len(a.VideoEffectID) > 80) ||
		a.SVG != "" && (n.Type != "image" || len(a.SVG) > 300000) ||
		(a.VideoCount != 0 || a.VideoMode != "") && n.Type != "video" || a.VideoCount < 0 || a.VideoCount > 8 {
		return false
	}
	switch a.VideoMode {
	case "", "auto", "frames", "reference", "edit", "draft", "final":
	default:
		return false
	}
	return true
}

func timelineOK(kind string, clips []TimelineClip) bool {
	// Clip IDs are editor metadata only. Reading a clip always requires an authorized canvas asset.
	if len(clips) > 30 || len(clips) > 0 && kind != "video" {
		return false
	}
	var duration float64
	for _, clip := range clips {
		duration += clip.End - clip.Start
		if !validID(clip.AssetID) || clip.AudioID != "" && !validID(clip.AudioID) ||
			!finite(clip.Start, 86400) || !finite(clip.End, 86400) ||
			clip.Start < 0 || clip.End-clip.Start < 0.039999 || duration > 600.00001 {
			return false
		}
	}

	return true
}
