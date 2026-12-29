package agent

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestScriptVisionUsesFrozenMarkersAndCountsVideoFrames(t *testing.T) {
	media := []canvas.ScriptMediaReference{{Kind: "image", AssetID: id()}, {Kind: "video", AssetID: id()}}
	snap := snapshot{Script: &scriptSnapshot{Media: media}}
	for _, marker := range []string{
		"opengencanvas-script-media:0:0",
		"opengencanvas-script-media:1:0",
		"opengencanvas-script-media:1:7",
	} {
		if _, _, err := scriptMediaIndex(marker, snap); err != nil {
			t.Fatal("valid marker rejected", marker)
		}
	}
	for _, marker := range []string{
		"opengencanvas-script-media:0:1",
		"opengencanvas-script-media:1:8",
		"opengencanvas-script-media:2:0",
		"opengencanvas-script-media:-1:0",
		"opengencanvas-script-media:01:0",
		"opengencanvas-script-media:1:0:extra",
	} {
		if _, _, err := scriptMediaIndex(marker, snap); err == nil {
			t.Fatal("forged marker accepted", marker)
		}
	}
	prompt := resolvedPrompt{Text: "编写脚本", ScriptMedia: media}
	if prompt.imageCount() != 9 {
		t.Fatal("video budget lost")
	}
	data, _ := json.Marshal(prompt.privateContent(true))
	var blocks []struct {
		Type string `json:"type"`
	}
	_ = json.Unmarshal(data, &blocks)
	count := 0
	for _, b := range blocks {
		if b.Type == "image" {
			count++
		}
	}
	if count != 9 {
		t.Fatal("visual inputs missing", count)
	}
}
