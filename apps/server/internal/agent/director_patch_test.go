package agent

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

func TestDirectorCompactBanquetPreservesSceneAndSnapshot(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorPatchProtocol
	snap.Document.Project.Scene.PanoramaAssetID = id()
	snap.Document.Preview = &canvas.DirectorPreview{AssetID: id()}
	before := raw(snap)
	upsert := []any{map[string]any{"id": snap.Document.Project.Objects[0].ID, "name": "宴会厅全景", "position": []int{0, 7, 16}, "lookAtPosition": []int{0, 1, 0}}}
	for i := 0; i < 12; i++ {
		upsert = append(upsert, map[string]any{"id": fmt.Sprintf("table-%d", i), "kind": "cube", "name": fmt.Sprintf("餐桌%d", i+1), "propModelId": "table", "position": []int{(i%3 - 1) * 4, 0, (i/3 - 2) * 4}})
	}
	encoded := raw(map[string]any{"upsert": upsert, "scene": map[string]any{"backgroundColor": "#28231e"}})
	if len(encoded) > 2000 {
		t.Fatal("representative banquet patch unexpectedly verbose", len(encoded))
	}
	result, err := parseDirectorResult(string(encoded), snap, snap.Document.UpdatedAt)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Project.Objects) != len(snap.Document.Project.Objects)+12 || result.Project.Objects[0].Name != "宴会厅全景" || result.Project.Scene.BackgroundColor != "#28231e" {
		t.Fatal("compact banquet not materialized")
	}
	for _, object := range result.Project.Objects[2:] {
		if object.PropModelID != "table" || !reflect.DeepEqual(object.Scale, canvas.DirectorVector3{1, 1, 1}) || !reflect.DeepEqual(object.Rotation, canvas.DirectorVector3{0, 0, 0}) {
			t.Fatal("server defaults missing")
		}
	}
	if result.Project.Scene.PanoramaAssetID != snap.Document.Project.Scene.PanoramaAssetID || result.Preview.AssetID != snap.Document.Preview.AssetID || !reflect.DeepEqual(result.Project.CameraPaths, snap.Document.Project.CameraPaths) || !reflect.DeepEqual(before, raw(snap)) {
		t.Fatal("patch changed saved assets, animation or frozen snapshot")
	}
	if _, err = parseDirectorResult(`{"upsert":[{"id":"guest","kind":"character","name":"宾客","position":[2,0,0]}]}`, snap, snap.Document.UpdatedAt); err != nil {
		t.Fatal("default character rejected", err)
	}
	if _, err = parseDirectorResult(`{"upsert":[{"id":"new-camera","kind":"camera","name":"近景","position":[0,2,5],"lookAtPosition":[0,1,0]}],"activeCameraId":"new-camera"}`, snap, snap.Document.UpdatedAt); err != nil {
		t.Fatal("default camera rejected", err)
	}
	removable := result.Project.Objects[len(result.Project.Objects)-1].ID
	snap.Document.Project = result.Project
	if _, err = parseDirectorResult(fmt.Sprintf(`{"remove":[%q]}`, removable), snap, snap.Document.UpdatedAt); err != nil {
		t.Fatal("object removal rejected", err)
	}
}

func TestDirectorCompactPatchRejectsUnsafeAndPartialEdits(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorPatchProtocol
	camera := snap.Document.Project.Objects[0].ID
	for _, content := range []string{
		`{}`, `{"upsert":[]}`, `{"objects":[]}`, `{"code":"fetch()"}`, `{"scene":{"panoramaAssetId":""}}`, `{"scene":{"unknown":1}}`,
		`{"upsert":[{"id":"new","kind":"cube","name":"桌子","position":[0,0]}]}`,
		`{"upsert":[{"id":"new","kind":"cube","name":"桌子","position":[0,0,0],"url":"https://example.test"}]}`,
		`{"upsert":[{"id":"new","kind":"cube","name":"桌子","position":[0,0,0],"propModelId":"invented"}]}`,
		`{"upsert":[{"id":"new","kind":"cube","name":"桌子","position":[0,0,0],"scale":[0,1,1]}]}`,
		`{"upsert":[{"id":"new","kind":"cube","name":"桌子","position":[0,0,0]},{"id":"new","color":"#ffffff"}]}`,
		`{"remove":["unknown"]}`, `{"activeCameraId":"missing"}`, `{"upsert":[{"id":"new"}]}`, `{"upsert":[null]}`,
		fmt.Sprintf(`{"upsert":[{"id":%q,"kind":"character"}]}`, camera),
		fmt.Sprintf(`{"remove":[%q]}`, camera),
		fmt.Sprintf(`{"remove":[%q,%q]}`, camera, camera),
		fmt.Sprintf(`{"remove":[%q],"upsert":[{"id":%q}]}`, camera, camera),
	} {
		before := raw(snap)
		if _, err := parseDirectorResult(content, snap, snap.Document.UpdatedAt); err == nil {
			t.Fatal("invalid patch accepted", content)
		}
		if !reflect.DeepEqual(before, raw(snap)) {
			t.Fatal("failed patch mutated frozen scene")
		}
	}
	items := make([]any, 33)
	for i := range items {
		items[i] = map[string]any{"id": fmt.Sprintf("prop-%d", i), "kind": "cube", "name": "道具", "position": []int{0, 0, 0}}
	}
	if _, err := parseDirectorResult(string(raw(map[string]any{"upsert": items})), snap, snap.Document.UpdatedAt); err == nil {
		t.Fatal("unbounded patch accepted")
	}
}

func TestDirectorOutputProtocolAndThinkingKeepBudgetAndExplicitConfiguration(t *testing.T) {
	window, limit := 1000000, 131072
	policy := platform.Defaults()
	snap := snapshot{Director: directorTaskFixture(t), UpstreamModel: "deepseek-v4.1-flash", Policy: &policy, Config: models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", ReasoningEffort: "provider-default", ContextWindow: &window, MaxOutputTokens: &limit}}
	if directorUsesNonThinking(snap) {
		t.Fatal("old accepted scene changed its reasoning policy")
	}
	snap.Director.OutputProtocol = directorPatchProtocol
	if !directorUsesNonThinking(snap) || outputLimit(snap) != 4096 {
		t.Fatal("compact scene did not use direct output within the administrator budget")
	}
	prompt, err := directorPrompt(snap.Director)
	if err != nil || !strings.Contains(prompt, `"upsert"`) || !strings.Contains(directorExecutionSystem(snap.Director), "scene patch") {
		t.Fatal("new protocol did not request compact scene edits", err)
	}
	for _, mutate := range []func(*snapshot){
		func(s *snapshot) { s.Config.ReasoningEffort = "high" },
		func(s *snapshot) { s.UpstreamModel = "deepseek-reasoner" },
		func(s *snapshot) { s.Config.CompatibilityProfile = "generic-chat-v1" },
		func(s *snapshot) { s.Director = nil },
	} {
		candidate := snap
		mutate(&candidate)
		if directorUsesNonThinking(candidate) {
			t.Fatal("scene override broadened outside verified default V4 mode")
		}
	}
	// The protocol is part of the encrypted execution snapshot, not a live default.
	var restored snapshot
	if json.Unmarshal(raw(snap), &restored) != nil || restored.Director.OutputProtocol != directorPatchProtocol {
		t.Fatal("output protocol not frozen")
	}
}
