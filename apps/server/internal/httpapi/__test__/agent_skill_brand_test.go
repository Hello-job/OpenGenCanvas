package httpapitest

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
)

func setupOpenGenCanvasSkillHTTP(t *testing.T) *imageAcceptanceHTTP {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	data, err := os.ReadFile("../../../../../tests/integration/fixtures/agent-harness/image-acceptance.json")
	imageHarnessMust(t, err)
	var fixture imageAcceptanceFixture
	imageHarnessMust(t, json.Unmarshal(data, &fixture))
	return setupImageAcceptanceHTTP(t, dsn, fixture)
}

func TestOpenGenCanvasSkillBrandHTTP(t *testing.T) {
	f := setupOpenGenCanvasSkillHTTP(t)
	f.service.Client = &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		var body struct{ Messages []harnessChatMessage }
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			return nil, err
		}
		var system []byte
		for _, msg := range body.Messages {
			if msg.Role == "system" || msg.Role == "developer" {
				system = append(system, msg.Content...)
			}
		}
		if !bytes.Contains(system, []byte("OpenGenCanvas Agent")) ||
			bytes.Contains(bytes.ToLower(system), []byte("minimax")) ||
			!bytes.Contains(system, []byte("list_available_models")) ||
			bytes.Contains(system, []byte("Lovart")) {
			t.Error("unexpected platform identity in the model request")
		}
		reply := `{"choices":[{"index":0,"delta":{"content":"请提供参考素材。"},"finish_reason":"stop"}]}`
		return imageHarnessReply(strings.NewReader("data: "+reply+"\n\ndata: [DONE]\n\n"), "text/event-stream"), nil
	})}
	catalog := imageHarnessJSON[struct{ Skills []skills.Skill }](t, f, "GET", "/api/v1/agent/skills", nil, 200)
	checks := map[string]string{
		"mm-reference-video-recreation-workflow": "SKILL.md",
		"mm-brand-kinetic-typography-promo":      "references/example-reelcraft.json",
		"brand-system-builder":                   "references/opengencanvas/SKILL.md",
	}
	for i, skill := range catalog.Skills {
		path, ok := checks[skill.ID]
		if !ok {
			continue
		}
		in := f.input(fmt.Sprintf("b6e00000-0000-4000-8100-%012d", i), "只说明需要提供的素材，暂不生成。", nil)
		in.SkillID, in.SkillRevision = skill.ID, skill.Revision
		run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
		endpoint := "/api/v1/agent/runs/" + run.ID
		f.waitRun(t, endpoint, "succeeded")
		body := string(f.request(t, "GET", endpoint+"/skill-resource?path="+url.QueryEscape(path), nil, f.token, 200))
		if !strings.Contains(body, "OpenGenCanvas") ||
			strings.Contains(strings.ToLower(body), "minimax") ||
			strings.Contains(body, "Lovart") {
			t.Fatalf("%s: invalid platform identity in %s", skill.ID, path)
		}
		if skill.ID == "mm-reference-video-recreation-workflow" && !strings.Contains(body, "list_available_models") {
			t.Fatal("missing capability-based selection policy")
		}
		delete(checks, skill.ID)
	}
	if len(checks) != 0 || f.posts.Load() != 0 {
		t.Fatal("missing skills or unexpected generation", checks, f.posts.Load())
	}
	t.Run("model_selection", func(t *testing.T) { exerciseSkillModelSelection(t, f) })
}

func exerciseSkillModelSelection(t *testing.T, f *imageAcceptanceHTTP) {
	catalog := imageHarnessJSON[struct{ Skills []skills.Skill }](t, f, "GET", "/api/v1/agent/skills", nil, 200)
	in := f.input("b6e00000-0000-4000-8100-000000050001", "生成一张原创角色设定图。", nil)
	for _, skill := range catalog.Skills {
		if skill.ID == "mm-original-character-sheet" {
			in.SkillID, in.SkillRevision = skill.ID, skill.Revision
		}
	}
	if in.SkillID == "" {
		t.Fatal("missing skill")
	}
	in.MediaOptions.Image = nil
	in.MediaOptions.VideoModels = &[]agent.MediaSelection{}
	f.service.Client = &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		var body struct{ Messages []harnessChatMessage }
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			return nil, err
		}
		var receipts []string
		for _, msg := range body.Messages {
			if msg.Role == "tool" {
				receipts = append(receipts, string(msg.Content))
			}
		}
		delta, finish := map[string]any{"content": "已完成角色设定图。"}, "stop"
		switch len(receipts) {
		case 0:
			delta, finish = imageHarnessToolCall(0, "list_available_models",
				map[string]any{"referenceImages": 0, "referenceVideos": 0}), "tool_calls"
		case 1:
			if !strings.Contains(receipts[0], f.selection.ID) || strings.Contains(receipts[0], f.video.ID) {
				return nil, fmt.Errorf("incorrect model scope: %s", receipts[0])
			}
			delta, finish = imageHarnessToolCall(1, "ogc_create_media",
				map[string]any{"kind": "image", "prompt": "harness-output-single"}), "tool_calls"
		}
		chunks := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n",
			mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta}}}),
			mustJSON(map[string]any{"choices": []any{
				map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish},
			}}))
		return imageHarnessReply(strings.NewReader(chunks), "text/event-stream"), nil
	})}
	run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
	f.waitRun(t, "/api/v1/agent/runs/"+run.ID, "succeeded")
	rows := f.media(t, run.SessionID, "")
	if len(rows) != 1 ||
		rows[0].ModelID != f.selection.ID ||
		rows[0].ModelRevision != f.selection.Revision ||
		rows[0].Generation == nil ||
		rows[0].Generation.Status != "succeeded" ||
		f.posts.Load() != 1 {
		t.Fatalf("expected one archived generation with matched model, got %s", mustJSON(rows))
	}
	session := imageHarnessJSON[struct{ Session agent.Session }](
		t, f, "GET", "/api/v1/agent/sessions/"+run.SessionID, nil, 200).Session
	if session.ID != run.SessionID ||
		session.MediaOptions.ImageModels != nil ||
		session.MediaOptions.VideoModels == nil ||
		len(*session.MediaOptions.VideoModels) != 0 {
		t.Fatal("implicit candidates leaked into session preferences or disabled kind was lost")
	}
}
