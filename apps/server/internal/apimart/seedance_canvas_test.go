package apimart

import "testing"

func TestCanvasSeedanceModes(t *testing.T) {
	p := map[string]any{"resolution": "1080p", "duration": 5, "ratio": "adaptive", "audio": true}
	final, err := seedanceBody("final", "upstream-draft", "do not forward", p, nil, nil, "")
	if err != nil || len(final) != 3 || final["draft_task_id"] != "upstream-draft" || final["prompt"] != nil {
		t.Fatal(final, err)
	}
	if _, err := seedanceBody("draft", "", "prompt", p, nil, nil, ""); err == nil {
		t.Fatal("draft accepted HD")
	}
	p["resolution"] = "480p"
	draft, err := seedanceBody("draft", "", "prompt", p, nil, nil, "")
	if err != nil || draft["draft"] != true {
		t.Fatal(draft, err)
	}
	frames, err := seedanceBody("frames", "", "prompt", p, []string{"a", "b"}, nil, "")
	if err != nil || frames["image_urls"] != nil {
		t.Fatal(frames, err)
	}
	refs := frames["image_with_roles"].([]map[string]string)
	if refs[0]["role"] != "first_frame" || refs[1]["role"] != "last_frame" {
		t.Fatal(refs)
	}
	edited, err := seedanceBody("edit", "", "prompt", p, nil, []string{"v"}, "a")
	if err != nil || edited["duration"] != -1 || edited["audio_urls"] == nil {
		t.Fatal(edited, err)
	}
}
