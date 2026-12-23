package canvas

import (
	"reflect"
	"testing"
)

func TestScriptApplicationChecksFrozenInputAndSharedMedia(t *testing.T) {
	base := scriptFixture()
	base.Assets[0].ImageNodeID = "af000000-0000-4000-8000-000000000003"
	base.Assets[0].AssetID = "af000000-0000-4000-8000-000000000004"
	base.Shots[0].ImagePrompt, base.Shots[0].VideoPrompt, base.Shots[0].Composed = "@旅人", "移动", true
	second := base.Shots[0]
	second.ID = "af000000-0000-4000-8000-000000000005"
	base.Shots = append(base.Shots, second)
	source := Node{Type: "script", Data: Data{Script: base}}
	replacement := Node{Type: "image", Data: Data{AssetID: "af000000-0000-4000-8000-000000000006"}}
	result := ScriptResult{Base: base, Document: base, UpdatedShotIDs: []string{base.Shots[0].ID}}
	doc, err := materializeScriptResult(result, source, map[string]Node{base.Assets[0].ImageNodeID: replacement})
	if err != nil || !doc.Shots[0].Composed || doc.Shots[1].Composed || doc.Revision != base.Revision+1 {
		t.Fatal("shared stale protection failed", err)
	}
	if reflect.DeepEqual(doc, base) {
		t.Fatal("result changed frozen snapshot")
	}
	changed := *base
	changed.Brief = "new input"
	source.Data.Script = &changed
	if _, err = materializeScriptResult(result, source, nil); err != ErrConflict {
		t.Fatal("new input overwritten", err)
	}
}
