package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

const videoSourceNode = "c6320000-0000-4000-8000-000000000099"

func videoHarnessReply(mode string, receipts int, model string) (map[string]any, string) {
	if receipts == 0 {
		return imageHarnessToolCall(0, "ogc_read_canvas", map[string]any{}), "tool_calls"
	}
	if mode == "stalled" || (mode == "repaired" && receipts <= 3) {
		// Invalid enum fails before any billable submission.
		args := map[string]any{"kind": "movie", "prompt": "harness-secret-prompt"}
		return imageHarnessToolCall(receipts, "ogc_create_media", args), "tool_calls"
	}
	if receipts == 1 || (mode == "repaired" && receipts == 4) {
		return imageHarnessToolCall(receipts, "ogc_create_media", map[string]any{
			"kind": "video", "prompt": "harness-" + mode,
			"modelId": model, "referenceNodeIds": []string{videoSourceNode}}), "tool_calls"
	}
	return map[string]any{"content": "已收到视频保存回执。"}, "stop"
}

func (f *imageAcceptanceHTTP) videoUpstream(r *http.Request) (*http.Response, error) {
	reply := func(s string) *http.Response { return imageHarnessReply(strings.NewReader(s), "application/json") }
	switch {
	case r.Method == "POST" && r.URL.Path == "/v1/uploads/images":
		reader, err := r.MultipartReader()
		if err != nil {
			return nil, err
		}
		part, err := reader.NextPart()
		if err != nil {
			return nil, err
		}
		data, err := io.ReadAll(part)
		if err != nil {
			return nil, err
		}
		for shot, png := range f.mixedPNGs {
			if bytes.Equal(data, png) {
				return reply(fmt.Sprintf(`{"url":"https://media.example.com/%s"}`, shot)), nil
			}
		}
		if !bytes.Equal(data, f.referencePNG) {
			return nil, errors.New("incorrect video source bytes")
		}
		return reply(`{"url":"https://media.example.com/source.png"}`), nil
	case r.Method == "POST" && r.URL.Path == "/v1/videos/generations":
		index := f.videoPosts.Add(1)
		var input struct {
			Prompt string
			Images []struct{ Role, URL string } `json:"image_with_roles"`
		}
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			return nil, err
		}
		want := "source.png"
		switch {
		case strings.Contains(input.Prompt, "mixed-explicit"):
			want = mixedSecond
		case strings.Contains(input.Prompt, "mixed-ask"):
			want = mixedFirst
		}
		if len(input.Images) != 1 || input.Images[0].Role != "first_frame" ||
			input.Images[0].URL != "https://media.example.com/"+want {
			return nil, errors.New("video first frame mismatch")
		}
		if strings.Contains(input.Prompt, "uncertain") {
			return nil, errors.New("connection lost after submission")
		}
		id := fmt.Sprintf("video_%d", index)
		if strings.Contains(input.Prompt, "mixed-explicit") {
			id += "_refresh"
		}
		return reply(fmt.Sprintf(`{"code":200,"data":[{"task_id":%q,"status":"submitted"}]}`, id)), nil
	case r.Method == "GET" && strings.HasPrefix(r.URL.Path, "/v1/tasks/video_"):
		f.videoPolls.Add(1)
		if strings.HasSuffix(r.URL.Path, "_refresh") {
			if _, err := os.Stat(f.mixedPollGate); errors.Is(err, os.ErrNotExist) {
				return reply(`{"code":200,"data":{"status":"processing"}}`), nil
			} else if err != nil {
				return nil, err
			}
		}
		return reply(fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed",`+
			`"result":{"videos":[{"url":["https://media.example.com/sample.mp4"]}]}}}`,
			strings.TrimPrefix(r.URL.Path, "/v1/tasks/"))), nil
	default:
		return nil, errors.New("unexpected video call")
	}
}

func exerciseVideoHarness(t *testing.T, f *imageAcceptanceHTTP, mode string) {
	t.Helper()
	n := map[string]int{"stalled": 1, "repaired": 2, "uncertain": 3, "model-unknown": 4}[mode]
	uid := func(i int) string { return fmt.Sprintf("c6320000-0000-4000-8000-%012d", n*100+i) }
	cid, page := uid(1), uid(2)
	path, query := "/api/v1/canvases/"+cid, "?canvasId="+cid
	f.request(t, "PUT", path, map[string]string{"name": "图生视频验收"}, f.token, 201)
	lease := imageHarnessJSON[canvas.Lease](t, f, "POST", path+"/lease", canvas.LeaseInput{SessionID: page}, 200)
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	source := f.uploadReference(t)
	seed := canvas.EmptyBatch(uid(3), 0)
	seed.Access = access
	seed.Nodes.Create = []canvas.Node{{ID: videoSourceNode, Type: "image", Name: "参考图", SchemaVersion: 1,
		Size: canvas.Size{Width: 320, Height: 320}, Data: canvas.Data{AssetID: source.ID}}}
	f.request(t, "POST", path+"/batch", seed, f.token, 200)
	in := f.input(uid(4), "用选中的参考图生成一个视频并保存到画布。harness-"+mode, nil)
	in.MediaOptions.Context = &canvas.AgentContext{CanvasID: cid, SelectedNodeIDs: []string{videoSourceNode}}
	in.MediaOptions.Video = &f.video
	if mode == "stalled" || mode == "repaired" {
		target := map[string]string{"stalled": "3", "repaired": "0"}[mode]
		if err := os.Remove(f.faultMarker + ".ready"); err != nil && !errors.Is(err, os.ErrNotExist) {
			t.Fatal(err)
		}
		imageHarnessMust(t, os.WriteFile(f.faultMarker, []byte(target), 0600))
	}
	modelCalls := f.chatCalls.Load()
	before, polls := f.videoPosts.Load(), f.videoPolls.Load()
	run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
	rp := "/api/v1/agent/runs/" + run.ID
	diagnostics := rp + "/diagnostics" + query
	f.request(t, "GET", diagnostics, nil, f.other, 404)
	f.request(t, "GET", rp+"/diagnostics", nil, f.token, 404)
	f.request(t, "GET", rp+"/diagnostics?canvasId="+uid(9), nil, f.token, 404)
	if mode == "model-unknown" {
		defer close(f.releaseModel)
		select {
		case <-f.modelInFlight:
		case <-time.After(15 * time.Second):
			t.Fatal("model POST did not begin")
		}
		imageHarnessMust(t, f.service.Execute(context.Background(), run.ID))
		f.waitRun(t, rp+query, "uncertain")
		d := verifyVideoDiagnostic(t, f, diagnostics, mode)
		if d.NextAction != "check_result" || d.FailureClass != "unknown_outcome" || len(d.Media) != 0 ||
			f.chatCalls.Load()-modelCalls != 1 || f.videoPosts.Load() != before {
			t.Fatal("unconfirmed model dispatch replayed", d)
		}
		return
	}
	if mode == "stalled" || mode == "repaired" {
		deadline := time.Now().Add(20 * time.Second)
		for {
			if _, err := os.Stat(f.faultMarker + ".ready"); err == nil {
				break
			}
			if time.Now().After(deadline) {
				t.Fatal("did not reach model dispatch boundary")
			}
			time.Sleep(20 * time.Millisecond)
		}
		imageHarnessMust(t, f.service.Execute(context.Background(), run.ID))
	}
	if mode == "stalled" {
		detail := f.waitRun(t, rp+query, "blocked")
		if detail.Run.ErrorCode != "agent_no_progress" || f.videoPosts.Load() != before {
			t.Fatal("wrong blocked outcome", detail.Run.ErrorCode)
		}
		if len(f.media(t, run.SessionID, query)) != 0 {
			t.Fatal("invalid arguments prepared a generation")
		}
		d := verifyVideoDiagnostic(t, f, diagnostics, mode)
		if d.FailureClass != "no_progress" || d.NextAction != "new_run" || d.Generation != 1 {
			t.Fatal("wrong diagnosis", d)
		}
		var failures int
		for _, step := range detail.Steps {
			if step.ErrorCode == "invalid_tool_arguments" {
				failures++
				if failures == 3 && !bytes.Contains(step.Result, []byte("再次提交前")) {
					t.Fatal("missing repair hint")
				}
			}
		}
		if failures != 4 {
			t.Fatal("wrong repeated error count", failures)
		}
		return
	}
	op := f.waitCanvasPreparation(t, run.SessionID, query)
	if mode == "repaired" {
		// Inject River's reclaimed-running-job boundary after the proposal committed and
		// before the original process received its canvas/tool receipt.
		imageHarnessMust(t, f.service.Execute(context.Background(), run.ID))
	}
	batch := op.Batch
	batch.Access = access
	f.request(t, "POST", path+"/batch", batch, f.token, 200)
	f.request(t, "POST", "/api/v1/agent/canvas-operations/"+op.ID+"/decision"+query,
		map[string]string{"status": "applied", "errorCode": ""}, f.token, 200)
	doc := imageHarnessJSON[canvas.Document](t, f, "GET", path, nil, 200)
	rows := f.media(t, run.SessionID, query)
	if len(rows) != 1 || rows[0].CanvasNodeID == nil {
		t.Fatal("expected exactly one prepared video")
	}
	submission := agent.CanvasSubmission{Revision: rows[0].Revision, CanvasRevision: doc.Canvas.Revision,
		SessionID: page, LeaseGeneration: lease.Generation}
	submitPath := "/api/v1/agent/media/" + rows[0].ID + "/canvas-submit" + query
	f.request(t, "POST", submitPath, submission, f.token, 200)
	if mode == "uncertain" {
		f.waitRun(t, rp+query, "uncertain")
		d := verifyVideoDiagnostic(t, f, diagnostics, mode)
		if d.NextAction != "check_result" || len(d.Media) != 1 ||
			d.Media[0].GenerationStatus != "uncertain" {
			t.Fatal("unknown outcome lost", d)
		}
	} else {
		var asset string
		deadline := time.Now().Add(25 * time.Second)
		for time.Now().Before(deadline) {
			time.Sleep(50 * time.Millisecond)
			d := imageHarnessJSON[agent.RunDiagnostics](t, f, "GET", diagnostics, nil, 200).Runs[0]
			if len(d.Media) == 1 && d.Media[0].CanvasResultState == "waiting" && d.NextAction == "save_canvas" {
				asset = d.Media[0].OutputAssetIDs[0]
				break
			}
		}
		if asset == "" {
			t.Fatal("video never reached pending canvas save")
		}
		doc = imageHarnessJSON[canvas.Document](t, f, "GET", path, nil, 200)
		saved := canvas.EmptyBatch(uid(5), doc.Canvas.Revision)
		saved.Access = access
		for _, node := range doc.Nodes {
			if node.ID == *rows[0].CanvasNodeID {
				node.Data.AssetID = asset
				saved.Nodes.Update = append(saved.Nodes.Update, canvas.NodeUpdate{ID: node.ID,
					Changes: canvas.NodeChanges{Data: &node.Data}})
			}
		}
		stale := saved
		stale.BaseRevision--
		f.request(t, "POST", path+"/batch", stale, f.token, 409)
		current := imageHarnessJSON[canvas.Document](t, f, "GET", path, nil, 200)
		if current.Canvas.Revision != saved.BaseRevision {
			t.Fatal("unexpected concurrent canvas revision after rejected write")
		}
		pending := imageHarnessJSON[agent.RunDiagnostics](t, f, "GET", diagnostics, nil, 200).Runs[0]
		if pending.NextAction != "save_canvas" || pending.Media[0].CanvasResultState != "waiting" {
			t.Fatal("failed save cleared the outstanding canvas result", pending)
		}
		f.request(t, "POST", path+"/batch", saved, f.token, 200)
		f.request(t, "POST", path+"/batch", saved, f.token, 200) // unknown save response
		f.waitRun(t, rp+query, "succeeded")
		d := verifyVideoDiagnostic(t, f, diagnostics, mode)
		m := d.Media[0]
		if m.CanvasResultState != "saved" || len(m.InputAssetIDs) != 1 || m.InputAssetIDs[0] != source.ID ||
			len(m.OutputAssetIDs) != 1 || m.OutputAssetIDs[0] != asset || m.DurationMS != 5000 ||
			f.videoPolls.Load() <= polls {
			t.Fatal("wrong final video receipt", m)
		}
		resumed := 0
		for _, event := range d.Events {
			if event.Type == "checkpoint_resumed" {
				resumed++
			}
		}
		if resumed != 2 {
			t.Fatal("expected pre-dispatch and proposal checkpoint recoveries", resumed)
		}
	}
	replay := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
	if replay.ID != run.ID || f.videoPosts.Load()-before != 1 {
		t.Fatal("replayed a billable submission")
	}
}

func verifyVideoDiagnostic(t *testing.T, f *imageAcceptanceHTTP, path, mode string) agent.DiagnosticRun {
	t.Helper()
	data := f.request(t, "GET", path, nil, f.token, 200)
	private := []string{"harness-secret-prompt", "mock-harness", "https://", "reasoningText",
		"encryptedSnapshot", "textDelta"}
	for _, secret := range private {
		if bytes.Contains(data, []byte(secret)) {
			t.Fatal("diagnostic exposed private data", secret)
		}
	}
	var report agent.RunDiagnostics
	imageHarnessMust(t, json.Unmarshal(data, &report))
	if len(report.Runs) != 1 || report.RunID != report.Runs[0].RunID || len(report.Runs[0].Steps) == 0 {
		t.Fatal("incomplete report")
	}
	run := report.Runs[0]
	if run.RuntimeRevision != "pi-1.4.0:harness-v3" || run.ModelSteps == 0 ||
		run.ModelSteps+run.ToolSteps != len(run.Steps) ||
		(run.Status != "succeeded" && run.FailureStepID == nil) {
		t.Fatal("diagnostic lost runtime version, step counts or failure step")
	}
	if out := os.Getenv("AGENT_HARNESS_REPORT"); out != "" {
		imageHarnessMust(t, os.MkdirAll(filepath.Dir(out), 0755))
		imageHarnessMust(t, os.WriteFile(filepath.Join(filepath.Dir(out), "video-"+mode+".json"), data, 0600))
	}
	return report.Runs[0]
}

// Delay a selected model turn at the protocol boundary, before Go records a
// dispatch. The replacement process runs the same installed Pi runtime without the delay.
func videoFaultRuntime(t *testing.T, f *imageAcceptanceHTTP, runtime string) string {
	t.Helper()
	dir := t.TempDir()
	f.faultMarker = filepath.Join(dir, "armed")
	script := fmt.Sprintf(`import fs from 'node:fs'
const marker = %q
if (fs.existsSync(marker)) {
  const target = Number(fs.readFileSync(marker, "utf8"))
  const write = process.stdout.write.bind(process.stdout)
  let rejections = 0
  process.stdout.write = (chunk, ...rest) => {
    const message = JSON.parse(chunk)
    if (message.type === 'tool_rejected') rejections++
    if (rejections === target && message.type === 'fetch' && fs.existsSync(marker)) {
      fs.renameSync(marker, marker + '.ready')
      return true
    }
    return write(chunk, ...rest)
  }
}
await import(%q)
`, f.faultMarker, runtime)
	path := filepath.Join(dir, "fault.mjs")
	imageHarnessMust(t, os.WriteFile(path, []byte(script), 0600))
	return path
}
