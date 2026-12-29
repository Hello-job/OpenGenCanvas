package agent

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/skillruntime"
)

func TestSkillMediaArguments(t *testing.T) {
	for _, in := range []skillMediaInput{
		{Kind: "video"}, {Kind: "video", AssetID: "x", OutputID: "y"},
		{Kind: "video", OutputID: "x", StartSeconds: -1}, {Kind: "audio", OutputID: "x", DurationSeconds: 61},
		{Kind: "image", OutputID: "x"}, {Kind: "audio", OutputID: "x", Language: "../../"},
	} {
		if in.valid(true) {
			t.Fatalf("accepted invalid transcription %+v", in)
		}
	}
	if !(skillMediaInput{Kind: "audio", OutputID: "x", Language: "zh", DurationSeconds: 30}).valid(true) {
		t.Fatal("valid input rejected")
	}
}

func TestSkillOutputUnicodePagination(t *testing.T) {
	value, code := skillOutputText(map[string]any{}, []byte("你好🌟世界"), skillOutputReadInput{Offset: 1, Limit: 2})
	if code != "" || value["content"] != "好🌟" || value["nextOffset"] != 3 {
		t.Fatal(value, code)
	}
	if _, code := skillOutputText(map[string]any{}, []byte("x"),
		skillOutputReadInput{Offset: 2}); code != "invalid_tool_arguments" {
		t.Fatal(code)
	}
	value, code = skillOutputText(map[string]any{}, []byte{0, 255}, skillOutputReadInput{})
	if code != "" || value["binary"] != true || value["content"] != nil {
		t.Fatal(value, code)
	}
}

func TestSkillOfflineMediaAndDependencies(t *testing.T) {
	if os.Getenv("TEST_SKILL_RUNTIME") != "1" {
		t.Skip("TEST_SKILL_RUNTIME required")
	}
	sandbox := skillruntime.Sandbox{Docker: "docker", Image: "opengencanvas-skill-runtime:web-v2"}
	features, err := sandbox.Capabilities(context.Background())
	if err != nil || features["speechRecognition"] != true {
		t.Fatal(features, err)
	}
	deps, err := sandbox.Run(context.Background(), skillruntime.Input{Language: "python", Source: `
import cv2, yaml, pptx, skia, librosa, soundfile, pyloudnorm, pedalboard, matplotlib, imageio_ffmpeg
from playwright.sync_api import sync_playwright
from pathlib import Path
import subprocess
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page();page.set_content('<h1>技能模板</h1>');page.screenshot(path='/workspace/out/page.png');b.close()
p=pptx.Presentation();p.slides.add_slide(p.slide_layouts[0]);p.save('/workspace/out/slides.pptx')
subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=160x120:d=2','-c:v','libx264',
 '-threads','2','-pix_fmt','yuv420p','/workspace/out/clip.mp4'],check=True)
print('dependencies-ok')
`})
	if err != nil || deps.ExitCode != 0 || deps.Error != "" {
		t.Fatalf("dependencies: %v %s %s", err, deps.Error, deps.Stdout)
	}
	var video []byte
	for _, f := range deps.Files {
		if f.Path == "clip.mp4" {
			video = f.Data
		}
	}
	source, _ := skillMediaScripts.ReadFile("skill_scripts/inspect.py")
	result, err := sandbox.Run(context.Background(), skillruntime.Input{Language: "python", Source: string(source),
		Args:   []string{`{"kind":"video","frames":4,"startSeconds":0,"durationSeconds":1}`},
		Inputs: []skillruntime.File{{Path: "media", Data: video}}})
	if err != nil || result.ExitCode != 0 || result.Error != "" || len(result.Files) != 2 {
		t.Fatalf("inspection: %v %s %s", err, result.Error, result.Stdout)
	}
	var report map[string]any
	if json.Unmarshal([]byte(result.Stdout), &report) != nil || report["nextStartSeconds"] != float64(1) {
		t.Fatal(result.Stdout)
	}
	speech, err := os.ReadFile("testdata/skill-speech.flac")
	if err != nil {
		t.Fatal(err)
	}
	source, _ = skillMediaScripts.ReadFile("skill_scripts/transcribe.py")
	result, err = sandbox.Run(context.Background(), skillruntime.Input{Language: "python", Source: string(source),
		Args:   []string{`{"kind":"audio","language":"en","startSeconds":0,"durationSeconds":30}`},
		Inputs: []skillruntime.File{{Path: "media", Data: speech}}})
	if err != nil || result.ExitCode != 0 || result.Error != "" {
		t.Fatalf("transcription: %v %s %s", err, result.Error, result.Stdout)
	}
	found := false
	for _, file := range result.Files {
		if file.Path == "transcript.srt" {
			found = strings.Contains(strings.ToLower(string(file.Data)), "country") &&
				strings.Contains(string(file.Data), " --> ")
		}
	}
	if !found {
		t.Fatalf("no meaningful timestamped speech: %s", result.Stdout)
	}
}
