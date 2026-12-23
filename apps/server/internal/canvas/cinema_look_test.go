package canvas

import "testing"

func TestCinemaLookInputs(t *testing.T) {
	look := &CinemaLook{
		Palette: &CinemaPalette{Name: "灰蓝海岸色调", Colors: []string{"#146f75", "#e5dfc0"}},
		Style:   "复古对称美学",
	}
	for _, kind := range []string{"image", "video"} {
		node := Node{Type: kind, Data: Data{Prompt: "镜头右移", CinemaLook: look}}
		if !look.valid(node) {
			t.Fatalf("valid look rejected on %s", kind)
		}
		input, err := connectedInputs(ExecutionInput{Kind: kind}, node, nil, nil)
		legacy := "镜头右移\n\n配色：灰蓝海岸色调（#146f75、#e5dfc0）\n\n画面风格：复古对称美学"
		want := legacy + "。以居中的正面机位和对称构图组织画面。布置层次清晰的舞台式场景，用柔和均匀的布光保留道具、服装和手工布景的细节。"
		if err != nil || input.Prompt != want {
			t.Fatalf("%s resolved %q: %v", kind, input.Prompt, err)
		}
		if !input.MatchesPrompt(want) || !input.MatchesPrompt(legacy) || input.MatchesPrompt(legacy+"。随意改写") {
			t.Fatalf("%s accepts only the saved prompt or its previous format", kind)
		}
	}
	if look.valid(Node{Type: "audio"}) {
		t.Fatal("accepted cinema settings on an audio node")
	}
	look.Palette.Colors = []string{"invalid"}
	if look.valid(Node{Type: "video"}) {
		t.Fatal("accepted an invalid color")
	}
}

func TestCinemaStyleColorDirection(t *testing.T) {
	for name, preset := range cinemaStylePresets {
		t.Run(name, func(t *testing.T) {
			look := &CinemaLook{Style: name}
			if got := look.styleDirection(); got != preset.Visual+preset.Color {
				t.Fatalf("without palette: %q", got)
			}
			look.Palette = &CinemaPalette{Name: "自定义", Colors: []string{"#abcdef"}}
			if got := look.styleDirection(); got != preset.Visual {
				t.Fatalf("with palette: %q", got)
			}
		})
	}
	look := &CinemaLook{Style: "旧画布的自定义风格"}
	node := Node{Type: "image", Data: Data{Prompt: "保留旧提示词", CinemaLook: look}}
	input, err := connectedInputs(ExecutionInput{Kind: "image"}, node, nil, nil)
	if err != nil || input.Prompt != "保留旧提示词\n\n画面风格：旧画布的自定义风格" || input.MatchesPrompt("") {
		t.Fatalf("existing custom style resolved %q: %v", input.Prompt, err)
	}
}
