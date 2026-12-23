package storage

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestSampleVideoDecodesBoundedChronologicalFrames(t *testing.T) {
	if !VideoSamplingAvailable() {
		t.Skip("FFmpeg and ffprobe required")
	}
	path := filepath.Join(t.TempDir(), "fixture.mp4")
	if out, err := exec.Command("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=8:duration=2", "-an", "-c:v", "mpeg4", path).CombinedOutput(); err != nil {
		t.Fatalf("fixture: %v %s", err, out)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	frames, err := SampleVideo(t.Context(), bytes.NewReader(data), 8)
	if err != nil || len(frames) != 8 {
		t.Fatal("sampling failed", err)
	}
	for index, frame := range frames {
		if frame.Seconds != float64(index)/4 {
			t.Fatal("timestamp order lost", frame.Seconds)
		}
		info, err := Inspect(frame.JPEG)
		if err != nil || info.MIME != "image/jpeg" || info.Width > 1024 || len(frame.JPEG) > 512*1024 {
			t.Fatal("invalid bounded frame", err)
		}
	}
	if bytes.Equal(frames[0].JPEG, frames[7].JPEG) {
		t.Fatal("different times returned the same frame")
	}
	if _, err := SampleVideo(t.Context(), bytes.NewBufferString("not a video"), 8); err == nil {
		t.Fatal("corrupt video accepted")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := SampleVideo(ctx, bytes.NewReader(data), 8); err == nil {
		t.Fatal("cancel ignored")
	}
}
