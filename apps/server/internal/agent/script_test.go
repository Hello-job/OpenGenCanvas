package agent

import (
	"encoding/json"
	"opengencanvas.local/server/internal/canvas"
	"reflect"
	"strings"
	"testing"
)

func scriptTaskFixture() *scriptSnapshot {
	aid, sid := id(), id()
	return &scriptSnapshot{Mode: "assets", Document: &canvas.ScriptDocument{SchemaVersion: 1, Revision: 2, Brief: "清晨的车站", Style: "写实", Assets: []canvas.ScriptAsset{{ID: aid, Kind: "character", Name: "旅人", Description: "用户设定", AssetID: id(), ImageNodeID: id()}}, Shots: []canvas.ScriptShot{{ID: sid, Duration: 5, Description: "旅人出发", AssetIDs: []string{aid}, ImagePrompt: "原图词", VideoPrompt: "原视频词", Composed: true}}}}
}
func TestScriptTaskResultMergesAndStableIdentity(t *testing.T) {
	snap := scriptTaskFixture()
	before := raw(snap.Document)
	content := string(raw(map[string]any{"assets": []any{map[string]any{"key": "person", "kind": "character", "name": "旅人", "description": "AI替换"}, map[string]any{"key": "scene", "kind": "scene", "name": "车站", "description": "晨雾"}}, "shots": []any{map[string]any{"id": snap.Document.Shots[0].ID, "assetKeys": []string{"person", "scene"}}}}))
	first, err := parseScriptResult(content, snap, "run-identity")
	if err != nil {
		t.Fatal(err)
	}
	second, err := parseScriptResult(content, snap, "run-identity")
	if err != nil || !reflect.DeepEqual(first, second) {
		t.Fatal("preview/apply identities are unstable", err)
	}
	if !reflect.DeepEqual(first.Assets[0], snap.Document.Assets[0]) || first.Shots[0].ID != snap.Document.Shots[0].ID || first.Shots[0].Description != "旅人出发" || first.Shots[0].Composed || len(first.Shots[0].AssetIDs) != 2 {
		t.Fatal("recognition overwrote manual input/binding", first)
	}
	if string(before) != string(raw(snap.Document)) {
		t.Fatal("snapshot mutated")
	}
}
func TestScriptTaskPartialPromptsAndInvalidRows(t *testing.T) {
	snap := scriptTaskFixture()
	snap.Mode = "prompts"
	second := snap.Document.Shots[0]
	second.ID = id()
	snap.Document.Shots = append(snap.Document.Shots, second)
	snap.ShotIDs = []string{snap.Document.Shots[0].ID, second.ID}
	good := map[string]any{"id": snap.ShotIDs[0], "imagePrompt": "@旅人出发", "videoPrompt": "镜头推进"}
	incomplete := map[string]any{"id": second.ID, "imagePrompt": "", "videoPrompt": "不完整"}
	result, err := parseScriptResult(string(raw(map[string]any{"shots": []any{good, incomplete}})), snap, id())
	if err != nil {
		t.Fatal(err)
	}
	if !result.Shots[0].Composed || result.Shots[1].Composed || result.Shots[1].ImagePrompt != "原图词" {
		t.Fatal("partial result corrupted", result)
	}
	for _, rows := range [][]any{{good, good}, {map[string]any{"id": id(), "imagePrompt": "x", "videoPrompt": "y"}}, {incomplete}} {
		if _, err := parseScriptResult(string(raw(map[string]any{"shots": rows})), snap, id()); err == nil {
			t.Fatal("invalid result accepted", rows)
		}
	}
	if _, err := parseScriptResult(strings.Repeat("x", 121*1024), snap, id()); err == nil {
		t.Fatal("unbounded result")
	}
}
func TestScriptTaskPromptAndRecoveryIdentity(t *testing.T) {
	snap := scriptTaskFixture()
	snap.Document.Draft = &canvas.ScriptDraftRequest{Text: "CLIENT INSTRUCTION MUST NOT APPEAR"}
	prompt, err := scriptPrompt(snap)
	if err != nil || strings.Contains(prompt, snap.Document.Assets[0].AssetID) || strings.Contains(prompt, "CLIENT INSTRUCTION") {
		t.Fatal("unsafe prompt projection", err)
	}
	input := Input{RequestID: id(), ModelID: id(), Script: &ScriptInput{CanvasID: id(), NodeID: id(), Mode: "assets", ScriptRevision: 2, SessionID: id(), LeaseGeneration: 1, CanvasRevision: 3}}
	first := inputHash(input)
	next := *input.Script
	input.Script = &next
	next.CanvasRevision = 99
	next.LeaseGeneration = 3
	next.SessionID = id()
	if inputHash(input) != first {
		t.Fatal("lease renewal changed recovery identity")
	}
	next.Mode = "full"
	if inputHash(input) == first {
		t.Fatal("semantic request change recovered old task")
	}
}

func TestScriptTaskUsesFrozenInputBriefWithoutChangingApplicationBase(t *testing.T) {
	snap := scriptTaskFixture()
	snap.Mode = "full"
	before := string(raw(snap.Document))
	snap.InputBrief = "用户要求\n\n参考文本 1（故事）\n已接受的上游文本"
	prompt, err := scriptPrompt(snap)
	if err != nil || !strings.Contains(prompt, "已接受的上游文本") || strings.Contains(prompt, snap.Document.Brief) {
		t.Fatal("effective input not used", err)
	}
	if before != string(raw(snap.Document)) {
		t.Fatal("canonical result base was changed")
	}
	encoded := raw(snap)
	var restored scriptSnapshot
	if err := json.Unmarshal(encoded, &restored); err != nil || restored.InputBrief != snap.InputBrief || !reflect.DeepEqual(restored.Document, snap.Document) {
		t.Fatal("frozen snapshot recovery lost input/base", err)
	}
}

func TestScriptTaskFullFieldsAndCanonicalCharacterIdentity(t *testing.T) {
	snap := scriptTaskFixture()
	snap.Mode = "full"
	content := `{"assets":[{"key":"person","kind":"character","name":"旅人","description":"形象"}],"shots":[{"duration":5,"description":"车站","shotSize":"中景","lighting":"月光","dialogue":"谁在那里","sound":"脚步声","camera":"推进","emotion":"紧张","bgm":"弦乐","sfx":"雨声","assetKeys":[],"dialogueLines":[{"kind":"speech","text":"谁在那里","characterKey":"person"},{"kind":"voiceover","text":"门开了"}]}]}`
	result, e := parseScriptResult(content, snap, "stable")
	if e != nil {
		t.Fatal(e)
	}
	shot := result.Shots[0]
	if shot.Emotion != "紧张" || shot.BGM != "弦乐" || shot.SFX != "雨声" || len(shot.DialogueLines) != 2 || shot.DialogueLines[0].CharacterRef != result.Assets[0].ID || len(shot.AssetIDs) != 1 {
		t.Fatal("full fields/character references lost")
	}
	repeat, e := parseScriptResult(content, snap, "stable")
	if e != nil || !reflect.DeepEqual(result, repeat) {
		t.Fatal("dialogue identity unstable", e)
	}
	if _, e = parseScriptResult(strings.Replace(content, `"kind":"character"`, `"kind":"scene"`, 1), snap, "stable"); e == nil {
		t.Fatal("non-character speaker accepted")
	}
	snap.Mode = "prompts"
	snap.Document = result
	snap.ShotIDs = []string{shot.ID}
	frame := id()
	snap.Document.Shots[0].ReferenceFrame = &canvas.ScriptReferenceFrame{AssetID: frame}
	snap.Document.Shots[0].CharacterDescriptions = map[string]string{result.Assets[0].ID: "这一镜的形象"}
	prompt, e := scriptPrompt(snap)
	if e != nil || !strings.Contains(prompt, "这一镜的形象") || !strings.Contains(prompt, "弦乐") || strings.Contains(prompt, frame) {
		t.Fatal("prompt context lost fields or exposed media identity", e)
	}
}
