package canvas

import (
	"encoding/json"
	"testing"
)

func TestPromptPartsMatchOrderedMediaAndRejectDanglingReferences(t *testing.T) {
	a := Node{ID: "aaaaaaaa-0000-4000-8000-000000000001", Type: "image", Data: Data{AssetID: "aaaaaaaa-0000-4000-8000-000000000002"}}
	b := Node{ID: "bbbbbbbb-0000-4000-8000-000000000001", Type: "video", Data: Data{AssetID: "bbbbbbbb-0000-4000-8000-000000000002"}}
	target := Node{ID: "cccccccc-0000-4000-8000-000000000001", Type: "video", Data: Data{Prompt: "[video 1] with [image 1] and [image 1]", PromptParts: []PromptPart{{Type: "reference", NodeID: b.ID}, {Type: "text", Text: " with "}, {Type: "reference", NodeID: a.ID}, {Type: "text", Text: " and "}, {Type: "reference", NodeID: a.ID}}}}
	nodes := map[string]Node{a.ID: a, b.ID: b, target.ID: target}
	edges := map[string]Edge{"a": {Source: a.ID, Target: target.ID, TargetPort: "reference-image", Order: 0}, "b": {Source: b.ID, Target: target.ID, TargetPort: "reference-video", Order: 1}}
	if !promptPartsOK(target, nodes, edges) {
		t.Fatal("mixed media rejected")
	}
	bad := target
	bad.Data.Prompt = "[video 2] with [image 1] and [image 1]"
	if promptPartsOK(bad, nodes, edges) {
		t.Fatal("wrong placeholder accepted")
	}
	bad = target
	bad.Type = "image"
	if promptPartsOK(bad, nodes, edges) {
		t.Fatal("video input on image accepted")
	}
	delete(edges, "a")
	if promptPartsOK(target, nodes, edges) {
		t.Fatal("dangling reference accepted")
	}
	raw, err := json.Marshal(PromptPart{Type: "text", Text: ""})
	if err != nil || string(raw) != `{"type":"text","text":""}` {
		t.Fatal("empty text broke the public union", string(raw), err)
	}
}
