package skillruntime

import (
	"context"
	"opengencanvas.local/server/internal/agent/skills"
	"os"
	"strings"
	"testing"
)

func TestScriptValidation(t *testing.T) {
	for _, input := range []Input{
		{Language: "shell", Source: "true"}, {Language: "python", Entry: "../../host"},
		{Language: "python",
			Entry:  "x.py",
			Source: "print(1)"},
		{Language: "python",
			Source: "x",
			Files:  map[string]string{"../x": "x"}},
	} {
		if input.Validate() == nil {
			t.Fatal("invalid script accepted")
		}
	}
}
func TestIsolatedRuntime(t *testing.T) {
	if os.Getenv("TEST_SKILL_RUNTIME") != "1" {
		t.Skip("TEST_SKILL_RUNTIME required")
	}
	sandbox := Sandbox{Docker: "docker", Image: "opengencanvas-skill-runtime:local"}
	result, err := sandbox.Run(context.Background(), Input{Language: "python", Source: `
import os, socket, subprocess
from pathlib import Path
assert os.getuid() == 65534
assert not Path('/var/run/docker.sock').exists()
assert not Path('/Users/example').exists()
try:
 Path('/root-forbidden').write_text('x')
 raise AssertionError('writable root')
except OSError:
 pass
s=socket.socket();s.settimeout(1)
assert s.connect_ex(('1.1.1.1',443))!=0
subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=0.2','out/tone.wav'],check=True)
Path('out/report.txt').write_text('中文模板已运行')
print('isolated-ok')
`})
	if err != nil ||
		result.ExitCode != 0 ||
		result.Error != "" ||
		len(result.Files) != 2 ||
		!strings.Contains(result.Stdout,
			"isolated-ok") {
		t.Fatalf("runtime failed: %+v %v", result, err)
	}
}

func TestImportedTemplateAndVideoRuntime(t *testing.T) {
	if os.Getenv("TEST_SKILL_RUNTIME") != "1" {
		t.Skip("TEST_SKILL_RUNTIME required")
	}
	var archive []byte
	for _, skill := range skills.Catalog() {
		if skill.ID == "mm-architecture-flythrough" {
			definition, err := skills.Resolve(skill.ID, skill.Revision)
			if err != nil {
				t.Fatal(err)
			}
			archive = definition.Archive
		}
	}
	sandbox := Sandbox{Docker: "docker", Image: "opengencanvas-skill-runtime:local"}
	result, err := sandbox.Run(context.Background(), Input{Archive: archive, Language: "python",
		Files: map[string]string{"title.html": "<html><meta charset='utf-8'><body><h1>中文模板</h1></body></html>"},
		Source: `
import subprocess
from pathlib import Path
print('video', flush=True)
subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=160x120:d=0.4',
 '-c:v','libx264','-threads','2','-pix_fmt','yuv420p','out/clip.mp4'],check=True,timeout=20)
subprocess.run(['python3','skill/scripts/validate_output.py','out/clip.mp4',
 '--expected-width','160','--expected-height','120','--decode-check'],check=True,timeout=20)
print('html', flush=True)
subprocess.run(['chromium','--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage',
 '--renderer-process-limit=2','--disable-extensions','--screenshot=/workspace/out/title.png',
 '--window-size=640,480','file:///workspace/files/title.html'],check=True,timeout=25,
 stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
print('node', flush=True)
subprocess.run(['node','--input-type=module','-e',
 "import * as THREE from 'three'; console.log('three', THREE.REVISION)"],check=True,timeout=20)
print('blender', flush=True)
subprocess.run(['blender','-b','-t','2','--factory-startup','--python-expr',
 "import bpy; bpy.ops.wm.save_as_mainfile(filepath='/workspace/out/scene.blend')"],check=True,timeout=25,
 stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
print('imported-video-template-ok')
`})
	if err != nil || result.ExitCode != 0 || result.Error != "" || len(result.Files) != 3 {
		t.Fatalf("template failed: exit=%d error=%s stdout=%s runtime=%v",
			result.ExitCode, result.Error, result.Stdout, err)
	}
}
