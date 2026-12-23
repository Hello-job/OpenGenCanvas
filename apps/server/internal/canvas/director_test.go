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
		character["visible"] = false
		if !empty {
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
