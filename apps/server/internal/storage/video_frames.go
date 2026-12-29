package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"time"
)

var ErrVideoDecode = errors.New("script_video_decode_failed")

type VideoFrame struct {
	Seconds float64
	JPEG    []byte
}

func VideoSamplingAvailable() bool {
	_, a := exec.LookPath("ffmpeg")
	_, b := exec.LookPath("ffprobe")
	return a == nil && b == nil
}

// SampleVideo decodes only a bounded, server-owned MP4 in a private temporary
// directory. No user path, network protocol, shell, subtitle or audio is executed.
func SampleVideo(ctx context.Context, input io.Reader, count int) ([]VideoFrame, error) {
	if !VideoSamplingAvailable() {
		return nil, errors.New("script_video_decoder_unavailable")
	}
	if count < 1 || count > 8 {
		return nil, ErrVideoDecode
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	dir, err := os.MkdirTemp("", "opengencanvas-script-video-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "input.mp4")
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	n, err := io.Copy(f, io.LimitReader(input, 256*1024*1024+1))
	closeErr := f.Close()
	if err != nil || closeErr != nil || n == 0 || n > 256*1024*1024 {
		return nil, ErrVideoDecode
	}
	probe := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-format_whitelist", "mov", "-select_streams", "v:0", "-show_entries", "format=duration:stream=width,height", "-of", "json", path)
	data, err := probe.Output()
	if err != nil {
		return nil, ErrVideoDecode
	}
	var info struct {
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
		Streams []struct {
			Width  int `json:"width"`
			Height int `json:"height"`
		} `json:"streams"`
	}
	if json.Unmarshal(data, &info) != nil || len(info.Streams) != 1 {
		return nil, ErrVideoDecode
	}
	duration, err := strconv.ParseFloat(info.Format.Duration, 64)
	if err != nil || math.IsNaN(duration) || math.IsInf(duration, 0) || duration <= 0 || duration > 300 || info.Streams[0].Width < 1 || info.Streams[0].Height < 1 || info.Streams[0].Width > 8192 || info.Streams[0].Height > 8192 {
		return nil, ErrVideoDecode
	}
	frames := make([]VideoFrame, 0, count)
	for i := 0; i < count; i++ {
		seconds := duration * float64(i) / float64(count)
		cmd := exec.CommandContext(ctx, "ffmpeg", "-v", "error", "-nostdin", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", "mov", "-ss", fmt.Sprintf("%.6f", seconds), "-i", path, "-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn", "-vf", "scale=1024:1024:force_original_aspect_ratio=decrease", "-threads", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "5", "pipe:1")
		output := &frameBuffer{}
		cmd.Stdout = output
		cmd.Stderr = io.Discard
		if err := cmd.Run(); err != nil {
			return nil, ErrVideoDecode
		}
		if _, err := Inspect(output.Bytes()); err != nil {
			return nil, ErrVideoDecode
		}
		frames = append(frames, VideoFrame{Seconds: seconds, JPEG: append([]byte(nil), output.Bytes()...)})
	}
	return frames, nil
}

type frameBuffer struct{ bytes.Buffer }

func (b *frameBuffer) Write(p []byte) (int, error) {
	if b.Len()+len(p) > 512*1024 {
		return 0, ErrVideoDecode
	}
	return b.Buffer.Write(p)
}
