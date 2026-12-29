// Package skillruntime runs offline creative jobs in an isolated container.
package skillruntime

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os/exec"
	"strings"
	"time"

	"opengencanvas.local/server/internal/agent/skills"
)

var ErrUnavailable = errors.New("skill_runtime_unavailable")
var ErrExecution = errors.New("skill_runtime_failed")

type Sandbox struct{ Docker, Image string }
type File struct {
	Path string `json:"path"`
	Data []byte `json:"data"`
}
type Input struct {
	Archive  []byte            `json:"archive"`
	Language string            `json:"language"`
	Entry    string            `json:"entry"`
	Source   string            `json:"source"`
	Args     []string          `json:"args"`
	Files    map[string]string `json:"files"`
	Inputs   []File            `json:"inputs"`
}
type Result struct {
	ExitCode int    `json:"exitCode"`
	Stdout   string `json:"stdout"`
	Files    []File `json:"files"`
	Error    string `json:"error"`
	Image    string `json:"image"`
}
type cappedBuffer struct {
	bytes.Buffer
	max int
}

func (b *cappedBuffer) Write(p []byte) (int, error) {
	if len(p) > b.max-b.Len() {
		return 0, ErrExecution
	}
	return b.Buffer.Write(p)
}
func (s Sandbox) Resolve(ctx context.Context) (string, error) {
	if s.Docker == "" || s.Image == "" || strings.HasPrefix(s.Image, "-") {
		return "", ErrUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, s.Docker, "image", "inspect", "--format", "{{.Id}}", s.Image).Output()
	image := strings.TrimSpace(string(out))
	if err != nil || len(image) != 71 || !strings.HasPrefix(image, "sha256:") {
		return "", ErrUnavailable
	}
	return image, nil
}
func (in Input) Validate() error {
	if in.Language != "python" && in.Language != "javascript" {
		return ErrExecution
	}
	if (in.Source == "") == (in.Entry == "") || len(in.Source) > 64000 || len(in.Args) > 64 || len(in.Files) > 64 {
		return ErrExecution
	}
	if in.Entry != "" && !skills.ValidResourcePath(in.Entry) {
		return ErrExecution
	}
	total := len(in.Source)
	for _, arg := range in.Args {
		if len(arg) > 4096 || strings.ContainsRune(arg, 0) {
			return ErrExecution
		}
	}
	for name, body := range in.Files {
		if !skills.ValidResourcePath(name) {
			return ErrExecution
		}
		total += len(body)
	}
	if total > 256<<10 {
		return ErrExecution
	}
	return nil
}
func (s Sandbox) Run(ctx context.Context, in Input) (Result, error) {
	if err := in.Validate(); err != nil {
		return Result{}, err
	}
	image, err := s.Resolve(ctx)
	if err != nil {
		return Result{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, 180*time.Second)
	defer cancel()
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		return Result{}, err
	}
	name := "opengencanvas-skill-" + hex.EncodeToString(random[:])
	args := []string{"run", "--rm", "--pull=never", "--name", name, "--network=none", "--read-only",
		"--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=256", "--memory=1g",
		"--memory-swap=1g", "--cpus=2", "--user=65534:65534", "--log-driver=none",
		"--tmpfs=/workspace:rw,nosuid,size=512m,uid=65534,gid=65534",
		"--tmpfs=/tmp:rw,noexec,nosuid,size=32m",
		"-i",
		image}
	cmd := exec.CommandContext(ctx, s.Docker, args...)
	input, err := json.Marshal(in)
	if err != nil || len(input) > 160<<20 {
		return Result{}, ErrExecution
	}
	cmd.Stdin = bytes.NewReader(input)
	out := &cappedBuffer{max: 46 << 20}
	cmd.Stdout, cmd.Stderr = out, &cappedBuffer{max: 4096}
	err = cmd.Run()
	// Also remove on output overflow, cancellation or a runner crash; never leave an orphan job.
	cleanup, stop := context.WithTimeout(context.Background(), 3*time.Second)
	defer stop()
	_ = exec.CommandContext(cleanup, s.Docker, "rm", "-f", name).Run()
	if err != nil {
		return Result{}, ErrExecution
	}
	var result Result
	if json.Unmarshal(out.Bytes(), &result) != nil || len(result.Files) > 64 {
		return Result{}, ErrExecution
	}
	total := 0
	seen := map[string]bool{}
	for _, file := range result.Files {
		total += len(file.Data)
		if !skills.ValidResourcePath(file.Path) || seen[file.Path] || total > 32<<20 {
			return Result{}, ErrExecution
		}
		seen[file.Path] = true
	}
	result.Image = image
	return result, nil
}
