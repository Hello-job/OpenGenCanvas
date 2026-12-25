package canvas

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

func TestDirectorDocumentRoundtrip(t *testing.T) {
	raw, err := os.ReadFile("../../../web/tests/fixtures/director.json")
	if err != nil {
		t.Fatal(err)
	}
	for _, empty := range []bool{false, true} {
		var input map[string]any
		if err = json.Unmarshal(raw, &input); err != nil {
			t.Fatal(err)
		}
		project := input["project"].(map[string]any)
		character := project["objects"].([]any)[1].(map[string]any)
		project["scene"].(map[string]any)["cameraRigsVisible"] = !empty
		character["visible"] = false
		if !empty {
			camera := project["objects"].([]any)[0].(map[string]any)
			camera["framing"] = map[string]any{"centerX": 0.36, "centerY": 0.55, "scale": 0.68, "aspect": 1.5}
			project["timelineFps"] = float64(25)
			key := map[string]any{"time": float64(1), "value": float64(2)}
			character["animation"] = map[string]any{"positionX": []any{key}}
		}
		character["characterPoseControls"] = map[string]any{}
		if empty {
			project["cameraPaths"] = []any{}
			project["cameraShots"] = []any{}
			project["cameraTimeline"] = map[string]any{"tracks": []any{}}
		}
		encoded, _ := json.Marshal(input)
		var document DirectorDeskNodeDocument
		if err = json.Unmarshal(encoded, &document); err != nil || !DirectorDocumentOK(&document) {
			t.Fatalf("invalid document: %v", err)
		}
		encoded, _ = json.Marshal(document)
		var output map[string]any
		_ = json.Unmarshal(encoded, &output)
		if !reflect.DeepEqual(input, output) {
			t.Fatalf("director response changed zero/empty fields: %s", encoded)
		}
	}
}

func TestDirectorPropertyTrackValidation(t *testing.T) {
	number := func(n float64) *float64 { return &n }
	key := func(at, value float64) DirectorPropertyKey { return DirectorPropertyKey{Time: &at, Value: &value} }
	for _, tc := range []struct {
		channel, kind string
		keys          []DirectorPropertyKey
		ok            bool
	}{
		{"fov", "camera", []DirectorPropertyKey{key(0, 50)}, true},
		{"fov", "character", []DirectorPropertyKey{key(0, 50)}, false},
		{"positionX", "character", []DirectorPropertyKey{key(0, 1), key(0, 2)}, false},
		{"scaleY", "cube", []DirectorPropertyKey{key(0, -1)}, false},
		{"positionX", "cube", []DirectorPropertyKey{{Value: number(1)}}, false},
		{"custom", "cube", []DirectorPropertyKey{key(0, 1)}, false},
	} {
		object := DirectorSceneObject{Kind: tc.kind, Animation: map[string][]DirectorPropertyKey{tc.channel: tc.keys}}
		if validPropertyTracks(object) != tc.ok {
			t.Errorf("unexpected validation result for %s %s", tc.kind, tc.channel)
		}
	}
}

func TestDirectorPropCatalog(t *testing.T) {
	raw, err := os.ReadFile("../../../web/src/pages/canvas/director/model-library/prop-catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	var catalog []struct {
		ID string `json:"id"`
	}
	if err = json.Unmarshal(raw, &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog) != 148 || len(directorCatalogProps) != len(catalog) {
		t.Fatal("prop catalog size mismatch")
	}
	seen := map[string]bool{}
	for _, entry := range catalog {
		if seen[entry.ID] || !directorPropOK(DirectorSceneObject{Kind: "cube", PropModelID: entry.ID}) {
			t.Fatalf("unexpected prop %q", entry.ID)
		}
		seen[entry.ID] = true
	}
	for _, test := range []struct {
		id      string
		version int
		valid   bool
	}{
		{"chair", 0, true}, {"chair", 2, true}, {"cone", 2, true}, {"capsule", 2, true},
		{"music/0", 0, false}, {"../models/robot.glb", 0, false}, {"chair", 5, false}, {catalog[0].ID, 2, false},
	} {
		if directorPropOK(DirectorSceneObject{
			Kind:             "cube",
			PropModelID:      test.id,
			PropModelVersion: test.version,
		}) != test.valid {
			t.Errorf("bad prop validation %q version %d", test.id, test.version)
		}
	}
}

func TestDirectorCameraFraming(t *testing.T) {
	number := func(v float64) *float64 { return &v }
	valid := DirectorCameraFraming{CenterX: number(0.4), CenterY: number(0.6), Scale: 0.83}
	if !directorFramingOK(DirectorSceneObject{Kind: "camera", Framing: &valid}) ||
		directorFramingOK(DirectorSceneObject{Kind: "character", Framing: &valid}) {
		t.Fatal("framing is only supported on cameras")
	}
	for _, change := range []func(*DirectorCameraFraming){
		func(f *DirectorCameraFraming) { f.CenterX = nil },
		func(f *DirectorCameraFraming) { f.CenterY = number(1.2) },
		func(f *DirectorCameraFraming) { f.Scale = 0 },
		func(f *DirectorCameraFraming) { f.Scale = 1.01 },
		func(f *DirectorCameraFraming) { f.Aspect = number(-1) },
	} {
		f := valid
		change(&f)
		if directorFramingOK(DirectorSceneObject{Kind: "camera", Framing: &f}) {
			t.Fatalf("invalid frame accepted: %+v", f)
		}
	}
}
