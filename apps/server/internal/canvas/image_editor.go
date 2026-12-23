package canvas

import (
	"encoding/json"
	"regexp"
	"strings"
)

type ImageBatch struct {
	Count     int      `json:"count"`
	RequestID string   `json:"requestId,omitempty"`
	NodeIDs   []string `json:"nodeIds,omitempty"`
}

func (b *ImageBatch) valid(node string) bool {
	if b.Count < 1 || b.Count > 8 {
		return false
	}
	if b.RequestID == "" {
		return len(b.NodeIDs) == 0
	}
	if !validID(b.RequestID) || len(b.NodeIDs) != b.Count || b.NodeIDs[0] != node {
		return false
	}
	seen := map[string]bool{}
	for _, id := range b.NodeIDs {
		if !validID(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}

type ImageAnalysis struct {
	SourceNodeID  string `json:"sourceNodeId"`
	SourceAssetID string `json:"sourceAssetId"`
	RequestID     string `json:"requestId"`
	ModelID       string `json:"modelId,omitempty"`
	ModelRevision string `json:"modelRevision,omitempty"`
}
type ImageEditorDocument struct {
	Version    int              `json:"version"`
	Width      int              `json:"width"`
	Height     int              `json:"height"`
	Background string           `json:"background"`
	Aspect     string           `json:"aspect"`
	Elements   []map[string]any `json:"elements"`
}

func (d *ImageEditorDocument) assetIDs() []string {
	var ids []string
	for _, el := range d.Elements {
		if id, ok := el["assetId"].(string); ok {
			ids = append(ids, id)
		}
	}
	return ids
}

var editorColor = regexp.MustCompile(`^(#[[:xdigit:]]{3,8}|transparent|rgba?\([0-9., %]+\))$`)

const commonEditorFields = "id type stroke strokeWidth rotation locked"

var editorKinds = map[string]string{
	"image": "x y width height assetId opacity flipX flipY",
	"path":  "points eraserStrokes",
	"pen":   "points anchors closed eraserStrokes",
	"line":  "x1 y1 x2 y2",
	"arrow": "x1 y1 x2 y2",
	"rect":  "x y width height fill cornerRadius shapeType",
	"text": "x y text fontSize fontFamily fontWeight fontStyle textAlign " +
		"letterSpacing lineHeight underline strike scaleX scaleY",
}
var requiredEditorFields = map[string]string{
	"image": "x y width height assetId", "text": "x y text fontSize fontFamily", "path": "points",
	"pen": "points", "line": "x1 y1 x2 y2", "arrow": "x1 y1 x2 y2", "rect": "x y width height fill",
}

func (d *ImageEditorDocument) valid() bool {
	if d.Version != 1 || d.Width < 1 || d.Width > 8192 || d.Height < 1 || d.Height > 8192 ||
		len(d.Background) > 64 || !editorColor.MatchString(d.Background) || len(d.Aspect) > 24 ||
		d.Elements == nil || len(d.Elements) > 256 {
		return false
	}
	seen := map[string]bool{}
	for _, el := range d.Elements {
		id, _ := el["id"].(string)
		if id == "" || len(id) > 100 || seen[id] || !validEditorElement(el) {
			return false
		}
		seen[id] = true
	}
	return true
}

func validEditorElement(el map[string]any) bool {
	kind, _ := el["type"].(string)
	fields, ok := editorKinds[kind]
	if !ok {
		return false
	}
	required := strings.Fields("stroke strokeWidth " + requiredEditorFields[kind])
	for _, key := range required {
		if _, ok := el[key]; !ok {
			return false
		}
	}
	allowed := " " + commonEditorFields + " " + fields + " "
	for key, value := range el {
		if !strings.Contains(allowed, " "+key+" ") || strings.Contains(key, " ") || !validEditorField(key, value) {
			return false
		}
	}
	return true
}
func validEditorField(k string, v any) bool {
	switch k {
	case "points", "eraserStrokes", "anchors":
		raw, err := json.Marshal(v)
		if err != nil || len(raw) > 120*1024 {
			return false
		}
		var pts []struct {
			X, Y, Width, StrokeWidth float64
			Move                     bool
			Stroke                   string
			PrecedingErasers         int
			In, Out                  *struct{ X, Y float64 }
			Points                   []struct{ X, Y float64 }
		}
		d := json.NewDecoder(strings.NewReader(string(raw)))
		d.DisallowUnknownFields()
		return d.Decode(&pts) == nil && pts != nil && len(pts) <= 12000
	case "stroke", "fill":
		if v == nil {
			return k == "fill"
		}
		s, ok := v.(string)
		return ok && editorColor.MatchString(s)
	case "assetId":
		id, ok := v.(string)
		return ok && validID(id)
	case "width", "height", "fontSize":
		n, ok := v.(float64)
		return ok && n > 0 && n <= 1000000
	case "id", "type", "text", "fontFamily", "fontStyle", "textAlign", "shapeType":
		s, ok := v.(string)
		return ok && len(s) <= 64000
	case "locked", "closed", "underline", "strike", "flipX", "flipY":
		_, ok := v.(bool)
		return ok
	default:
		n, ok := v.(float64)
		return ok && n >= -1000000 && n <= 1000000
	}
}
func imageExtrasOK(n Node) bool {
	if b := n.Data.ImageBatch; b != nil && (n.Type != "image" || !b.valid(n.ID)) {
		return false
	}
	a := n.Data.ImageAnalysis
	if a != nil &&
		(n.Type != "text" || !validID(a.SourceNodeID) || !validID(a.SourceAssetID) ||
			!validID(a.RequestID) || (a.ModelID == "") != (a.ModelRevision == "") ||
			(a.ModelID != "" && !validID(a.ModelID)) || len(a.ModelRevision) > 150) {
		return false
	}
	if s := n.Data.ImageStyle; s != nil && (n.Type != "text" || !s.Valid() || a != nil) {
		return false
	}
	d := n.Data.ImageEditor
	return d == nil ||
		(n.Type == "image" && d.valid() && n.Data.Repaint == nil &&
			n.Data.LayerComposition == nil && n.Data.ImageOperation == nil)
}
