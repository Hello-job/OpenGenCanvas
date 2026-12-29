package agent

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/canvas"
)

func directorTaskFixture(t *testing.T) *directorSnapshot {
	t.Helper()
	encoded, err := os.ReadFile("../../../web/tests/fixtures/director.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc canvas.DirectorDeskNodeDocument
	if err = json.Unmarshal(encoded, &doc); err != nil {
		t.Fatal(err)
	}
	doc.Generation = &canvas.DirectorGeneration{RequestID: id(), ModelID: id(), ModelRevision: "chat-v1:1", DocumentUpdatedAt: doc.UpdatedAt, Prompt: "两位旅人在车站告别", Status: "pending"}
	return &directorSnapshot{CanvasID: id(), NodeID: id(), Document: &doc, Media: []canvas.ScriptMediaReference{}}
}

func TestDirectorPromptAndFrozenResult(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.Document.Project.Scene.PanoramaAssetID = id()
	snap.Document.Preview = &canvas.DirectorPreview{AssetID: id()}
	before := raw(snap)
	prompt, err := directorPrompt(snap)
	if err != nil || strings.Contains(prompt, snap.Document.Project.Scene.PanoramaAssetID) || strings.Contains(prompt, snap.Document.Preview.AssetID) || !strings.Contains(prompt, snap.Document.Generation.Prompt) {
		t.Fatal("unsafe or incomplete prompt", err)
	}
	var project canvas.DirectorDeskProject
	_ = json.Unmarshal(raw(snap.Document.Project), &project)
	project.Scene.PanoramaAssetID = ""
	project.CameraShots = nil
	project.Objects[0].Name = "新机位"
	result, err := parseDirectorResult(string(raw(project)), snap, time.Now().UTC().Format(time.RFC3339Nano))
	if err != nil || result.Generation.Status != "applied" || result.Project.Scene.PanoramaAssetID != snap.Document.Project.Scene.PanoramaAssetID || !reflect.DeepEqual(result.Project.CameraShots, snap.Document.Project.CameraShots) || result.Preview.AssetID != snap.Document.Preview.AssetID {
		t.Fatal("result did not preserve archived resources", err)
	}
	var original directorSnapshot
	_ = json.Unmarshal(before, &original)
	if !reflect.DeepEqual(snap, &original) {
		t.Fatal("parsing mutated the snapshot")
	}
}

func TestDirectorChatSkillGuidance(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorCommandsProtocol
	for label, clue := range map[string]string{
		"3D搭景": "可编辑对象", "3D预演": "时间线上", "角色姿势": "静态动作", "角色动作": "运动轨迹",
	} {
		snap.Document.Generation.Prompt = label + "：两位旅人在车站告别"
		input, err := directorPrompt(snap)
		if err != nil || !strings.Contains(input, snap.Document.Generation.Prompt) || !strings.Contains(input, clue) {
			t.Fatalf("missing frozen skill guidance for %s: %v", label, err)
		}
	}
	if directorSkillGuide("我在写角色动作：从车站离开") != "" {
		t.Fatal("a mention inside a request selected a skill")
	}
}

func TestDirectorRejectsInvalidOutput(t *testing.T) {
	snap := directorTaskFixture(t)
	project := snap.Document.Project
	project.CameraShots = nil
	var valid map[string]any
	_ = json.Unmarshal(raw(project), &valid)
	mutations := []func(map[string]any){
		func(m map[string]any) { m["code"] = "fetch('https://example.test')" },
		func(m map[string]any) { m["activeCameraId"] = "missing-camera" },
		func(m map[string]any) { m["scene"].(map[string]any)["panoramaAssetId"] = id() },
		func(m map[string]any) {
			m["objects"].([]any)[1].(map[string]any)["characterModelId"] = "invented-model"
		},
		func(m map[string]any) { m["objects"].([]any)[0].(map[string]any)["fov"] = 0 },
		func(m map[string]any) { m["objects"].([]any)[0].(map[string]any)["position"] = []float64{1, 2} },
		func(m map[string]any) { m["cameraShots"] = []any{map[string]any{"id": "shot", "assetId": id()}} },
	}
	for index, mutate := range mutations {
		var candidate map[string]any
		_ = json.Unmarshal(raw(valid), &candidate)
		mutate(candidate)
		if _, err := parseDirectorResult(string(raw(candidate)), snap, snap.Document.UpdatedAt); err == nil {
			t.Fatal("invalid scene accepted", index)
		}
	}
	for _, content := range []string{strings.Repeat("x", 121*1024), "{}", string(raw(project)) + "{}"} {
		if _, err := parseDirectorResult(content, snap, snap.Document.UpdatedAt); err == nil {
			t.Fatal("invalid/bounded JSON accepted")
		}
	}
}

func TestDirectorRecoveryHashKeepsSemanticInput(t *testing.T) {
	in := Input{RequestID: id(), ModelID: id(), ModelRevision: "chat-v1:1", Director: &DirectorInput{CanvasID: id(), NodeID: id(), CanvasRevision: 2, SessionID: id(), LeaseGeneration: 3, DocumentUpdatedAt: time.Now().UTC().Format(time.RFC3339Nano)}}
	original := inputHash(in)
	source := *in.Director
	in.Director = &source
	source.CanvasRevision, source.SessionID, source.LeaseGeneration = 99, id(), 20
	if inputHash(in) != original {
		t.Fatal("recovery depended on live lease")
	}
	source.DocumentUpdatedAt = "2026-01-01T00:00:00Z"
	if inputHash(in) == original {
		t.Fatal("changed scene base recovered old request")
	}
}
