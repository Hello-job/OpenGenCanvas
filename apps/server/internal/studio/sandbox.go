package studio

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os/exec"
	"strings"
	"time"
)

type Sandbox struct {
	Docker string
	Image  string
}
type BuiltScene struct {
	Bytes    []byte
	Duration float64
	Bounds   []float64
}
type BuildError struct{ Diagnostic string }

func (e *BuildError) Error() string { return ErrBuild.Error() }
func (e *BuildError) Unwrap() error { return ErrBuild }

type cappedBuffer struct {
	bytes.Buffer
	max int
}

func (b *cappedBuffer) Write(p []byte) (int, error) {
	if len(p) > b.max-b.Len() {
		return 0, errors.New("scene_output_limit")
	}
	return b.Buffer.Write(p)
}
func (s Sandbox) Available(ctx context.Context) bool {
	_, err := s.ResolveImage(ctx)
	return err == nil
}
func (s Sandbox) ResolveImage(ctx context.Context) (string, error) {
	if s.Docker == "" || s.Image == "" {
		return "", ErrUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, s.Docker, "image", "inspect", "--format", "{{.Id}}", s.Image).Output()
	id := strings.TrimSpace(string(out))
	if err != nil || len(id) != 71 || !strings.HasPrefix(id, "sha256:") {
		return "", ErrUnavailable
	}
	return id, nil
}
func (s Sandbox) Build(ctx context.Context, source string) (BuiltScene, error) {
	if s.Docker == "" || s.Image == "" {
		return BuiltScene{}, ErrUnavailable
	}
	if len(source) == 0 || len(source) > 60000 {
		return BuiltScene{}, ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	name := "opengencanvas-scene-" + NewID()
	// No host mounts, daemon socket, network, environment credentials, root user,
	// capabilities, writable rootfs or inherited entry point supplied by a client.
	cmd := exec.CommandContext(ctx, s.Docker, "run", "--rm", "--pull=never", "--name", name, "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=32", "--memory=512m", "--memory-swap=512m", "--cpus=1", "--user=65534:65534", "--tmpfs=/tmp:rw,noexec,nosuid,size=16m", "--log-driver=none", "-i", s.Image)
	input, _ := json.Marshal(map[string]string{"source": source})
	cmd.Stdin = bytes.NewReader(input)
	output := &cappedBuffer{max: 45 * 1024 * 1024}
	cmd.Stdout = output
	cmd.Stderr = &cappedBuffer{max: 4096}
	err := cmd.Run()
	if ctx.Err() != nil {
		cleanup, c := context.WithTimeout(context.Background(), 3*time.Second)
		defer c()
		_ = exec.CommandContext(cleanup, s.Docker, "rm", "-f", name).Run()
		return BuiltScene{}, ErrBuild
	}
	var result struct {
		Bounds   []float64 `json:"bounds"`
		GLB      string    `json:"glb"`
		Duration float64   `json:"duration"`
		Error    string    `json:"error"`
	}
	if json.Unmarshal(output.Bytes(), &result) != nil {
		return BuiltScene{}, ErrBuild
	}
	if result.Error != "" {
		return BuiltScene{}, &BuildError{Diagnostic: result.Error}
	}
	if err != nil {
		return BuiltScene{}, ErrBuild
	}
	data, e := base64.StdEncoding.DecodeString(result.GLB)
	if e != nil || !number(result.Duration, 0, 600) {
		return BuiltScene{}, ErrBuild
	}
	if _, e = InspectGLB(data); e != nil {
		return BuiltScene{}, ErrBuild
	}
	if len(result.Bounds) != 0 && len(result.Bounds) != 6 {
		return BuiltScene{}, ErrBuild
	}
	for _, value := range result.Bounds {
		if !number(value, -10000, 10000) {
			return BuiltScene{}, ErrBuild
		}
	}
	return BuiltScene{Bytes: data, Duration: result.Duration, Bounds: result.Bounds}, nil
}
