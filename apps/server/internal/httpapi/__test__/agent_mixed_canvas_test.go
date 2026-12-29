package httpapitest

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

const mixedFirst = "mixed-shot-one"
const mixedSecond = "mixed-shot-two"

type harnessChatMessage struct {
	Role    string
	Content json.RawMessage
}

func mixedReferencePNGs(t *testing.T) map[string][]byte {
	t.Helper()
	outputs := make(map[string][]byte)
	for name, pixel := range map[string]color.RGBA{mixedFirst: {R: 220, A: 255}, mixedSecond: {B: 220, A: 255}} {
		frame := image.NewRGBA(image.Rect(0, 0, 64, 64))
		for y := range 64 {
			for x := range 64 {
				frame.SetRGBA(x, y, pixel)
			}
		}
		var buf bytes.Buffer
		imageHarnessMust(t, png.Encode(&buf, frame))
		outputs[name] = buf.Bytes()
	}
	return outputs
}

// Make the model use only the tool receipts it actually received. In particular it
// cannot query the DB for a future node or assume which request completed first.
func (f *imageAcceptanceHTTP) mixedReply(mode string, history []harnessChatMessage, calls int,
	referencePolicy bool) (map[string]any, string, error) {
	ask := mode == "mixed-ask"
	if !referencePolicy {
		return nil, "", errors.New("video source policy missing")
	}
	if ask && calls == 0 {
		q := agent.Question{ID: "video-source", Title: "用哪张生成图制作视频？", Options: []agent.QuestionOption{
			{ID: "first", Label: "生成的第一张图"}, {ID: "second", Label: "生成的第二张图"}}}
		args := map[string]any{"questions": []agent.Question{q}}
		return imageHarnessToolCall(calls, "request_user_input", args), "tool_calls", nil
	}
	offset := 0
	if ask {
		offset = 1
	}
	tool := func(name string, args any) (map[string]any, string, error) {
		return imageHarnessToolCall(calls, name, args), "tool_calls", nil
	}
	switch calls - offset {
	case 0:
		return tool("ogc_read_canvas", map[string]any{})
	case 1:
		items := []any{}
		for _, shot := range []string{mixedFirst, mixedSecond} {
			items = append(items, map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": shot})
		}
		return tool("ogc_create_media_batch", map[string]any{"items": items})
	case 2:
		var answered bool
		var batch struct{ Requests []agent.MediaRequest }
		for _, msg := range history {
			if msg.Role != "tool" {
				continue
			}
			var content string
			if json.Unmarshal(msg.Content, &content) != nil {
				continue
			}
			var reply struct {
				Requests []agent.MediaRequest
				Answers  []agent.Answer
			}
			if json.Unmarshal([]byte(content), &reply) != nil {
				continue
			}
			if len(reply.Requests) > 0 {
				batch.Requests = reply.Requests
			}
			for _, a := range reply.Answers {
				if a.QuestionID == "video-source" && len(a.OptionIDs) == 1 && a.OptionIDs[0] == "first" {
					answered = true
				}
			}
		}
		// The compact receipt omits prompts. Requests retain submission order.
		want := 1
		if ask {
			if !answered {
				return nil, "", errors.New("missing first-image answer in tool receipt")
			}
			want = 0
		}
		if len(batch.Requests) != 2 {
			return nil, "", errors.New("missing completed image batch in model context")
		}
		row := batch.Requests[want]
		if row.Kind == "image" && row.CanvasResultState == "saved" && row.CanvasNodeID != nil {
			return tool("ogc_create_media", map[string]any{"kind": "video", "modelId": f.video.ID, "prompt": mode,
				"referenceNodeIds": []string{*row.CanvasNodeID}})
		}
		return nil, "", errors.New("missing selected saved image in model context")
	default:
		return map[string]any{"content": "图片和视频已保存。"}, "stop", nil
	}
}

func TestAgentMixedCanvasBrowser(t *testing.T) {
	if os.Getenv("AGENT_MIXED_BROWSER") != "1" {
		t.Skip("run test-agent-harness.py --mixed-browser")
	}
	dsn := os.Getenv("TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_harness_") {
		t.Fatal("isolated database required")
	}
	f := setupImageAcceptanceHTTP(t, dsn, imageAcceptanceFixture{Requirement: agent.ImageRequirementInput{
		Count: 2, Width: 1024, Height: 1024}, MismatchedWidth: 960})
	listener, err := net.Listen("tcp", "127.0.0.1:18191")
	imageHarnessMust(t, err)
	server := httptest.NewUnstartedServer(f.handler)
	imageHarnessMust(t, server.Listener.Close())
	server.Listener = listener
	server.Start()
	defer server.Close()
	for i, mode := range []string{"explicit", "ask"} {
		t.Run(mode, func(t *testing.T) { exerciseMixedCanvasBrowser(t, f, i+1, mode) })
	}
}

func exerciseMixedCanvasBrowser(t *testing.T, f *imageAcceptanceHTTP, n int, mode string) {
	t.Helper()
	uid := func(i int) string { return fmt.Sprintf("beea0000-0000-4000-8000-%012d", n*100+i) }
	cid := uid(1)
	path := "/api/v1/canvases/" + cid
	f.request(t, "PUT", path, map[string]string{"name": "多图与视频验收 " + mode}, f.token, 201)
	lease := imageHarnessJSON[canvas.Lease](t, f, "POST", path+"/lease", canvas.LeaseInput{SessionID: uid(2)}, 200)
	source := f.uploadReference(t)
	seed := canvas.EmptyBatch(uid(3), 0)
	seed.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
	seed.Nodes.Create = []canvas.Node{{ID: uid(4), Type: "image", Name: "原始参考图", SchemaVersion: 1,
		Size: canvas.Size{Width: 320, Height: 320}, Data: canvas.Data{AssetID: source.ID}}}
	f.request(t, "POST", path+"/batch", seed, f.token, 200)
	f.request(t, "POST", path+"/lease/release", seed.Access, f.token, 204)
	text := "用选中的参考图生成两张图片，再制作一个视频，都保存到当前验收画布。"
	if mode == "explicit" {
		text += "用生成的第二张图制作视频。"
	}
	// Configure this isolated session's models and permissions before typing into the real composer.
	setup := f.input(uid(5), "harness-missing", nil)
	setup.MediaOptions.Video = &f.video
	setup.MediaOptions.Context = &canvas.AgentContext{CanvasID: cid, SelectedNodeIDs: []string{uid(4)}}
	images, videos, refs := f.posts.Load(), f.videoPosts.Load(), f.referencePosts.Load()
	previous := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", setup, 202)
	f.waitRun(t, "/api/v1/agent/runs/"+previous.ID+"?canvasId="+cid, "succeeded")
	cfg := map[string]any{
		"base": f.origin, "cookie": sessionCookie, "token": f.token, "mode": mode, "instruction": text,
		"session": previous.SessionID, "canvas": cid, "node": uid(4), "reference": source.ID, "gate": f.mixedPollGate}
	cmd := exec.Command("python3", "../../../../../tests/integration/agent-mixed-canvas-browser.py")
	cmd.Stdin = strings.NewReader(mustJSON(cfg))
	cmd.Stderr = os.Stderr
	data, err := cmd.Output()
	imageHarnessMust(t, err)
	var result map[string]any
	imageHarnessMust(t, json.Unmarshal(data, &result))
	var parent string
	imageHarnessMust(t, f.service.DB.ORM.Raw(`SELECT metadata->>'ogc_traceparent' FROM river_job
		WHERE queue='agents' AND args->>'runId'=? ORDER BY id LIMIT 1`, result["runId"]).Scan(&parent).Error)
	tid, _ := result["traceId"].(string)
	if len(tid) != 32 || !strings.HasPrefix(parent, "00-"+tid+"-") {
		t.Fatal("trace ID lost between browser request and first River job")
	}
	imagePosts, videoPosts := f.posts.Load()-images, f.videoPosts.Load()-videos
	referencePosts := f.referencePosts.Load() - refs
	if imagePosts != 2 || videoPosts != 1 || referencePosts != 2 {
		t.Fatal("wrong reference or duplicate dispatch after reload/replay", imagePosts, videoPosts, referencePosts)
	}
	result["imagePosts"], result["videoPosts"] = imagePosts, videoPosts
	result["postsWithOriginalReference"] = referencePosts
	dir := filepath.Dir(os.Getenv("AGENT_HARNESS_REPORT"))
	imageHarnessMust(t, os.MkdirAll(dir, 0755))
	receipt, err := json.MarshalIndent(result, "", "  ")
	imageHarnessMust(t, err)
	imageHarnessMust(t, os.WriteFile(filepath.Join(dir, "mixed-"+mode+".json"), receipt, 0600))
}
