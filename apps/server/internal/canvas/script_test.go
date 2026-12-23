package canvas

import (
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"strings"
	"testing"
)

func scriptFixture() *ScriptDocument {
	return &ScriptDocument{
		SchemaVersion: 1, Revision: 1, Brief: "夜晚的车站", Style: "冷色调",
		Assets: []ScriptAsset{{ID: "af000000-0000-4000-8000-000000000001", Kind: "character", Name: "旅人", Description: "带着旧手提箱"}},
		Shots:  []ScriptShot{{ID: "af000000-0000-4000-8000-000000000002", Duration: 5, Description: "旅人走入车站", ShotSize: "全景", Lighting: "月光", Camera: "缓慢推进", AssetIDs: []string{"af000000-0000-4000-8000-000000000001"}}},
	}
}

func TestScriptDocumentBoundaries(t *testing.T) {
	if !ScriptDocumentOK(scriptFixture()) {
		t.Fatal("valid editable script rejected")
	}
	tests := []struct {
		name   string
		mutate func(*ScriptDocument)
	}{
		{"schema", func(d *ScriptDocument) { d.SchemaVersion = 2 }},
		{"revision", func(d *ScriptDocument) { d.Revision = 0 }},
		{"brief", func(d *ScriptDocument) { d.Brief = strings.Repeat("文", 8001) }},
		{"empty shots", func(d *ScriptDocument) { d.Shots = nil }},
		{"too many shots", func(d *ScriptDocument) { d.Shots = make([]ScriptShot, 101) }},
		{"duplicate shots", func(d *ScriptDocument) { d.Shots = append(d.Shots, d.Shots[0]) }},
		{"missing assets", func(d *ScriptDocument) { d.Assets = nil }},
		{"duplicate assets", func(d *ScriptDocument) { d.Assets = append(d.Assets, d.Assets[0]) }},
		{"asset role", func(d *ScriptDocument) { d.Assets[0].Kind = "video" }},
		{"asset name", func(d *ScriptDocument) { d.Assets[0].Name = " " }},
		{"asset id", func(d *ScriptDocument) { d.Assets[0].AssetID = "other" }},
		{"node id", func(d *ScriptDocument) { d.Assets[0].ImageNodeID = "other" }},
		{"duration low", func(d *ScriptDocument) { d.Shots[0].Duration = 0 }},
		{"duration high", func(d *ScriptDocument) { d.Shots[0].Duration = 61 }},
		{"duration nan", func(d *ScriptDocument) { d.Shots[0].Duration = math.NaN() }},
		{"prompt length", func(d *ScriptDocument) { d.Shots[0].ImagePrompt = strings.Repeat("a", 8001) }},
		{"null refs", func(d *ScriptDocument) { d.Shots[0].AssetIDs = nil }},
		{"unknown ref", func(d *ScriptDocument) { d.Shots[0].AssetIDs[0] = "af000000-0000-4000-8000-000000000003" }},
		{"duplicate refs", func(d *ScriptDocument) { d.Shots[0].AssetIDs = append(d.Shots[0].AssetIDs, d.Shots[0].AssetIDs[0]) }},
		{"empty composed prompt", func(d *ScriptDocument) { d.Shots[0].Composed = true }},
		{"draft future", func(d *ScriptDocument) {
			d.Draft = &ScriptDraftRequest{RequestID: d.Assets[0].ID, ModelID: d.Shots[0].ID, ModelRevision: "v1", Text: "生成镜头", BaseRevision: 2}
		}},
		{"draft byte limit", func(d *ScriptDocument) {
			d.Draft = &ScriptDraftRequest{RequestID: d.Assets[0].ID, ModelID: d.Shots[0].ID, ModelRevision: "v1", Text: strings.Repeat("中", 11000), BaseRevision: 1}
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			doc := scriptFixture()
			test.mutate(doc)
			if ScriptDocumentOK(doc) {
				t.Fatal("invalid document accepted")
			}
		})
	}
}

func TestScriptNodeIsolationAndRoundTrip(t *testing.T) {
	node := Node{ID: "af000000-0000-4000-8000-000000000004", Type: "script", SchemaVersion: 1, Name: "脚本", Size: Size{Width: 420, Height: 260}, Data: Data{Script: scriptFixture()}}
	doc := node.Data.Script
	doc.Shots[0].ImagePrompt, doc.Shots[0].VideoPrompt, doc.Shots[0].Composed = "车站全景", "旅人走入车站，镜头推进", true
	doc.Draft = &ScriptDraftRequest{RequestID: doc.Assets[0].ID, ModelID: doc.Shots[0].ID, ModelRevision: "v1", Text: "生成镜头", BaseRevision: 1}
	if !nodeOK(node) || !validateGraph(map[string]Node{node.ID: node}, nil) {
		t.Fatal("valid script node rejected")
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	var restored ScriptDocument
	if err = json.Unmarshal(raw, &restored); err != nil || !reflect.DeepEqual(doc, &restored) {
		t.Fatal("script roundtrip lost false, empty strings or arrays", err)
	}
	for _, field := range []string{"text", "prompt", "generation", "task", "assets"} {
		bad := node
		switch field {
		case "text":
			bad.Data.Text = "leak"
		case "prompt":
			bad.Data.Prompt = "leak"
		case "generation":
			bad.Data.Generation = &Generation{}
		case "task":
			bad.TaskID = doc.Shots[0].ID
		case "assets":
			bad.ScriptAssets = []Asset{}
		}
		if nodeOK(bad) {
			t.Fatalf("accepted script with %s", field)
		}
	}
	other := Node{ID: "af000000-0000-4000-8000-000000000005", Type: "text", SchemaVersion: 1, Name: "text", Size: Size{Width: 350, Height: 180}}
	nodes := map[string]Node{node.ID: node, other.ID: other}
	edge := Edge{ID: "af000000-0000-4000-8000-000000000006", Source: node.ID, Target: other.ID, SourcePort: "script", TargetPort: "prompt"}
	if validateGraph(nodes, map[string]Edge{edge.ID: edge}) {
		t.Fatal("script output allowed")
	}
	edge.Source, edge.Target, edge.SourcePort = other.ID, node.ID, "text"
	if !validateGraph(nodes, map[string]Edge{edge.ID: edge}) {
		t.Fatal("text script input rejected")
	}
	node.Data.Script.Assets[0].ImageNodeID = other.ID
	if scriptNodeLinksOK(node, nodes) {
		t.Fatal("text link accepted as script image")
	}
	delete(nodes, other.ID)
	if !scriptNodeLinksOK(node, nodes) {
		t.Fatal("deleted image link should remain inert")
	}
}

func TestScriptDraftModes(t *testing.T) {
	mode := func(value string) *string { return &value }
	shotID := scriptFixture().Shots[0].ID
	tests := []struct {
		name    string
		mode    *string
		shotIDs []string
		valid   bool
	}{
		{name: "legacy full", valid: true},
		{name: "explicit full", mode: mode("full"), valid: true},
		{name: "assets", mode: mode("assets"), valid: true},
		{name: "targeted prompts", mode: mode("prompts"), shotIDs: []string{shotID}, valid: true},
		{name: "unknown mode", mode: mode("replace")},
		{name: "empty mode", mode: mode("")},
		{name: "prompts missing targets", mode: mode("prompts")},
		{name: "prompts empty targets", mode: mode("prompts"), shotIDs: []string{}},
		{name: "prompts duplicate targets", mode: mode("prompts"), shotIDs: []string{shotID, shotID}},
		{name: "prompts unknown target", mode: mode("prompts"), shotIDs: []string{"af000000-0000-4000-8000-000000000099"}},
		{name: "prompts malformed target", mode: mode("prompts"), shotIDs: []string{"not-a-shot"}},
		{name: "legacy full with targets", shotIDs: []string{shotID}},
		{name: "full with targets", mode: mode("full"), shotIDs: []string{shotID}},
		{name: "full with empty targets", mode: mode("full"), shotIDs: []string{}},
		{name: "assets with targets", mode: mode("assets"), shotIDs: []string{shotID}},
		{name: "assets with empty targets", mode: mode("assets"), shotIDs: []string{}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			doc := scriptFixture()
			doc.Draft = &ScriptDraftRequest{RequestID: doc.Assets[0].ID, ModelID: shotID, ModelRevision: "v1", Text: "生成草稿", BaseRevision: 1, Mode: test.mode, ShotIDs: test.shotIDs}
			if got := ScriptDocumentOK(doc); got != test.valid {
				t.Fatalf("draft validation got %v want %v", got, test.valid)
			}
			if test.valid {
				raw, err := json.Marshal(doc)
				if err != nil {
					t.Fatal(err)
				}
				var restored ScriptDocument
				if err = json.Unmarshal(raw, &restored); err != nil || !reflect.DeepEqual(doc, &restored) {
					t.Fatal("draft recovery lost mode or targeted shot identity", err)
				}
				if test.mode == nil && strings.Contains(string(raw), `"mode"`) {
					t.Fatal("legacy full draft gained an explicit mode")
				}
			}
		})
	}
	t.Run("target batch boundary", func(t *testing.T) {
		doc := scriptFixture()
		doc.Draft = &ScriptDraftRequest{RequestID: doc.Assets[0].ID, ModelID: shotID, ModelRevision: "v1", Text: "更新双轨提示词", BaseRevision: 1, Mode: mode("prompts")}
		for i := 0; i < 21; i++ {
			shot := doc.Shots[0]
			shot.ID = fmt.Sprintf("af000000-0000-4000-8000-%012d", i+100)
			doc.Shots = append(doc.Shots, shot)
			doc.Draft.ShotIDs = append(doc.Draft.ShotIDs, shot.ID)
			if i == 19 && !ScriptDocumentOK(doc) {
				t.Fatal("20 valid target shots rejected")
			}
		}
		if ScriptDocumentOK(doc) {
			t.Fatal("21 target shots accepted")
		}
	})
}
