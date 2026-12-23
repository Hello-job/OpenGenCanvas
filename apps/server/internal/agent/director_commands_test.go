package agent

import (
	"encoding/json"
	"reflect"
	"testing"
)

func commandBatch(snap *directorSnapshot, commands string) json.RawMessage {
	return raw(map[string]any{"base_revision": directorSceneRevision(snap.Document.Project), "commands": json.RawMessage(commands)})
}

func TestDirectorCommandsCompileEditableSceneAndOutputs(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorCommandsProtocol
	snap.Document.Generation.Prompt = "两人走到桌前，推近并截图，录制动画视频"
	before := string(raw(snap))
	commands := `[
	{"op":"add_character","ref":"traveler","at":[-1,0,0],"body":"female","pose":"wave"},
	{"op":"add_prop","ref":"desk","asset":"table","at":[0,0,-2]},
	{"op":"add_camera","ref":"close-camera","look_at":"traveler","shot_size":"close","angle":"low"},
	{"op":"animate_character","ref":"traveler","seconds":3,"keyframes":[[-1,0,0],[1,0,-2]],"action":"walk-cycle"},
	{"op":"animate_camera","ref":"close-camera","seconds":3,"keyframes":[[0,2,7],[0,2,4]],"look_at":"traveler"},
	{"op":"capture","ref":"close-camera"},
	{"op":"record"}]`
	doc, err := compileDirectorCommands(commandBatch(snap, commands), snap, snap.Document.UpdatedAt)
	if err != nil {
		t.Fatal(err)
	}
	if doc.Project.ActiveCameraID != "close-camera" || len(doc.Project.CameraPaths) != len(snap.Document.Project.CameraPaths)+1 || len(doc.Project.CameraTimeline.Tracks) != len(snap.Document.Project.CameraTimeline.Tracks)+1 || directorObject(&doc.Project, "traveler").MotionPath == nil {
		t.Fatal("not native editable motion", doc)
	}
	if len(doc.Generation.Outputs) != 2 || doc.Generation.Outputs[0].Kind != "image" || doc.Generation.Outputs[1].Kind != "video" || doc.Generation.Outputs[0].ID == doc.Generation.Outputs[1].ID {
		t.Fatal("invalid outputs")
	}
	if doc.Generation.Outputs[0].DocumentUpdatedAt != doc.UpdatedAt || doc.Generation.Outputs[1].DocumentUpdatedAt != doc.UpdatedAt {
		t.Fatal("output plan lost prepared scene identity")
	}
	again, err := compileDirectorCommands(commandBatch(snap, commands), snap, snap.Document.UpdatedAt)
	if err != nil || !reflect.DeepEqual(doc, again) {
		t.Fatal("recovery changed output identity", err)
	}
	if before != string(raw(snap)) {
		t.Fatal("modified accepted snapshot")
	}
}

func TestDirectorCommandsRejectInvalidBatchWithoutPartialChanges(t *testing.T) {
	snap := directorTaskFixture(t)
	snap.OutputProtocol = directorCommandsProtocol
	before := string(raw(snap))
	for _, commands := range []string{
		`[]`,
		`[{"op":"add_prop","ref":"x","asset":"table","at":[0,0,0]},{"op":"update","ref":"missing","at":[0,0,0]}]`,
		`[{"op":"add_camera","ref":"x","look_at":"missing"}]`,
		`[{"op":"add_prop","ref":"x","asset":"arbitrary-mesh","at":[0,0,0]}]`,
		`[{"op":"add_prop","ref":"x","asset":"table","at":[0,0]}]`,
		`[{"op":"add_prop","ref":"x","asset":"table","at":[0,0,0],"url":"https://example.test"}]`,
		`[{"op":"set_duration","seconds":null}]`,
		`[{"op":"capture"}]`,
		`[{"op":"record"}]`,
		`[{"op":"add_group","ref":"g","members":["missing"]}]`,
	} {
		if _, err := compileDirectorCommands(commandBatch(snap, commands), snap, snap.Document.UpdatedAt); err == nil {
			t.Fatal("invalid command accepted", commands)
		}
		if before != string(raw(snap)) {
			t.Fatal("invalid command partially mutated original")
		}
	}
	var in map[string]any
	_ = json.Unmarshal(commandBatch(snap, `[{"op":"read"}]`), &in)
	in["base_revision"] = "scene_old"
	if _, err := compileDirectorCommands(raw(in), snap, snap.Document.UpdatedAt); err == nil {
		t.Fatal("stale revision accepted")
	}
}

func TestDirectorOutputIntentAndVersionedTools(t *testing.T) {
	for _, prompt := range []string{"布置场景", "不要截图", "不需要截图", "do not capture"} {
		if directorOutputRequested(prompt, "capture") {
			t.Fatal("unrequested output", prompt)
		}
	}
	snap := snapshot{Director: &directorSnapshot{OutputProtocol: directorChatProtocol}}
	if executionDefinitions(snap, Run{})[2].Name != "director_prepare_scene" {
		t.Fatal("changed frozen v1 tools")
	}
	snap.Director.OutputProtocol = directorCommandsProtocol
	if executionDefinitions(snap, Run{})[2].Name != "director_apply" {
		t.Fatal("missing semantic tool")
	}
}
