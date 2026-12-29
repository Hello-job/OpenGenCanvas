package agent

import (
	"strings"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestCanvasScriptReadProjection(t *testing.T) {
	node := canvas.Node{
		Type: "script",
		Data: canvas.Data{Script: &canvas.ScriptDocument{
			SchemaVersion: 1, Revision: 7, Brief: "旅人在车站告别", Style: "冷色写实",
			Assets: []canvas.ScriptAsset{{ID: "local-character", Kind: "character", Name: "旅人", Description: "手提旧箱", AssetID: "private-asset-id", ImageNodeID: "private-image-node-id"}},
			Shots: []canvas.ScriptShot{
				{ID: "shot-second-id", Duration: 5, Description: "车站全景", ShotSize: "全景", Lighting: "月光", Dialogue: "再见", Sound: "脚步", Camera: "推进", AssetIDs: []string{"local-character"}, ImagePrompt: "旅人背影", VideoPrompt: "旅人向前走"},
				{ID: "shot-first-id", Duration: 3.5, Description: "手的特写", AssetIDs: []string{"local-character"}},
			},
			Draft: &canvas.ScriptDraftRequest{RequestID: "private-request-id", ModelID: "private-model-id", ModelRevision: "private-model-revision", Text: "private saved AI request", BaseRevision: 6},
		}},
		ScriptAssets: []canvas.Asset{{ID: "private-asset-id", URL: "https://private.example/asset?token=private-token"}},
	}
	got := canvasNodeText(node)
	for _, required := range []string{"剧情或创意：旅人在车站告别", "美术风格：冷色写实", "资产 1（角色）：旅人", "描述：手提旧箱", "镜头 1 · 5 秒", "镜头 2 · 3.5 秒", "画面：车站全景", "景别：全景", "光影：月光", "对白·旁白：再见", "音效：脚步", "运镜：推进", "参考资产：旅人", "图片提示词：旅人背影", "视频提示词：旅人向前走"} {
		if !strings.Contains(got, required) {
			t.Errorf("script projection missing %q", required)
		}
	}
	if strings.Index(got, "车站全景") > strings.Index(got, "手的特写") {
		t.Fatal("script shot order changed")
	}
	for _, excluded := range []string{"private-", "local-character", "shot-second-id", "shot-first-id", "https://", "token="} {
		if strings.Contains(got, excluded) {
			t.Errorf("script projection leaked %q", excluded)
		}
	}
	if string([]rune(got)[:8]) != clipText(got, 8) {
		t.Fatal("script preview truncation must use Unicode characters")
	}
}

func TestCanvasNodeReadProjectionPreservesExistingContent(t *testing.T) {
	for _, test := range []struct {
		node canvas.Node
		want string
	}{
		{canvas.Node{Type: "text", Data: canvas.Data{Text: "正文", Prompt: "ignored"}}, "正文"},
		{canvas.Node{Type: "image", Data: canvas.Data{Prompt: "图片提示词"}}, "图片提示词"},
		{canvas.Node{Type: "script"}, ""},
	} {
		if got := canvasNodeText(test.node); got != test.want {
			t.Fatalf("%s text got %q want %q", test.node.Type, got, test.want)
		}
	}
	// The read support must not extend the Agent's writable node type contract.
	for _, definition := range canvasDefinitions() {
		if definition.Name != "ogc_propose_edits" {
			continue
		}
		properties := definition.Parameters["properties"].(map[string]any)
		operations := properties["operations"].(map[string]any)
		items := operations["items"].(map[string]any)
		fields := items["properties"].(map[string]any)
		types := fields["nodeType"].(map[string]any)["enum"].([]string)
		for _, kind := range types {
			if kind == "script" {
				t.Fatal("read support granted script creation")
			}
		}
	}
}
