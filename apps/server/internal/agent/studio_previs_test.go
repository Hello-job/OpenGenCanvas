package agent

import (
	"encoding/json"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/studio"
)

func TestStudioPrevisFrozenSkillAndContract(t *testing.T) {
	snap := &studioSnapshot{PrevisInstructions: studioPrevisInstructions}
	var restored studioSnapshot
	if json.Unmarshal(raw(snap), &restored) != nil || !strings.Contains(studioExecutionSystem(&restored), "# 白模运镜预演") {
		t.Fatal("product skill missing from frozen execution")
	}
	if studioExecutionSystem(&studioSnapshot{}) != studioSystem {
		t.Fatal("legacy run acquired new instructions")
	}
	for _, name := range []string{"studio_edit_scene", "studio_build_scene"} {
		found := false
		for _, def := range studioDefinitions() {
			if def.Name == name {
				found = strings.Contains(string(raw(def.Parameters)), "cameraPlanJson")
			}
		}
		if !found {
			t.Fatal("camera plan not exposed to model: " + name)
		}
	}
	if _, err := prepareStudioCameraPlan(studio.EmptyDocument(), `{"shots":[],"execute":"anything"}`); err == nil {
		t.Fatal("unknown plan fields accepted")
	}
}

func TestStudioCameraPolicyRequiresExplicitIntent(t *testing.T) {
	input := `{"subjectId":"base/actor","subjectMotion":"animated","framing":"follow","shots":[{"id":"chase","cameraId":"camera","name":"Chase","motion":"follow","position":[0,2,-5],"lookAt":[0,1,0],"duration":8}]}`
	plan, err := decodeStudioCameraPlan(input, studioCameraPolicy)
	if err != nil || plan.Shots[0].TargetID != "base/actor" || plan.Shots[0].Tracking != "follow" {
		t.Fatalf("declared conditions were not inherited: %v", err)
	}
	for _, bad := range []string{strings.Replace(input, `"framing":"follow",`, "", 1), strings.Replace(input, `"subjectMotion":"animated",`, "", 1), strings.Replace(input, `"subjectId":"base/actor",`, "", 1)} {
		if _, err := decodeStudioCameraPlan(bad, studioCameraPolicy); err == nil {
			t.Fatal("new policy accepted undeclared subject conditions")
		}
	}
	var restored studioSnapshot
	if json.Unmarshal(raw(studioSnapshot{CameraPolicy: studioCameraPolicy}), &restored) != nil || restored.CameraPolicy != studioCameraPolicy {
		t.Fatal("camera policy was not frozen")
	}
	if _, err := decodeStudioCameraPlan(`{"shots":[]}`, ""); err != nil {
		t.Fatal("legacy policy changed")
	}
}
