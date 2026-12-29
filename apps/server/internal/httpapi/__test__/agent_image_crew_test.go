package httpapitest

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

func imageCrewReply(
	messages []harnessChatMessage,
	tools []struct{ Function struct{ Name string } },
	calls int,
) (map[string]any, bool) {
	var director, member, camera bool
	for _, msg := range messages {
		director = director || msg.Role == "user" && bytes.Contains(msg.Content, []byte("harness-image-crew"))
		camera = camera || msg.Role == "system" && bytes.Contains(msg.Content, []byte("cinematographer"))
	}
	for _, tool := range tools {
		member = member || tool.Function.Name == "submit_image_direction"
	}
	if member {
		if len(tools) != 1 {
			return map[string]any{"content": "unexpected capabilities"}, true
		}
		if calls > 0 {
			return map[string]any{"content": "方案已提交。"}, true
		}
		direction := "青灰色调，暖黄点缀，保留手绘纸纹。"
		if camera {
			direction = "低视角，柔和的侧逆光，突出主体轮廓。"
		}
		return imageHarnessToolCall(0, "submit_image_direction", map[string]string{"direction": direction}), true
	}
	if !director {
		return nil, false
	}
	switch calls {
	case 0:
		// An eager proposal must leave no request before both departments deliver.
		return imageHarnessToolCall(
			calls,
			"ogc_create_media",
			map[string]string{"kind": "image", "prompt": "early", "crewLead": "main"},
		), true
	case 1, 2:
		// A new provider call ID cannot create another paid run for this role.
		return imageHarnessToolCall(
			calls,
			"delegate_image_direction",
			map[string]string{"role": "art_direction", "brief": "确定车站系列的色调和材质。"},
		), true
	case 3:
		return imageHarnessToolCall(
			calls,
			"delegate_image_direction",
			map[string]string{"role": "cinematography", "brief": "确定车站分镜的机位与光线。"},
		), true
	case 4:
		var items []map[string]string
		for _, lead := range []string{"art_direction", "main", "cinematography"} {
			items = append(items, map[string]string{"kind": "image", "prompt": "station " + lead, "crewLead": lead})
		}
		return imageHarnessToolCall(calls, "ogc_create_media_batch", map[string]any{"items": items}), true
	}
	return map[string]any{"content": "完成。"}, true
}

func exerciseImageCrew(t *testing.T, f *imageAcceptanceHTTP) {
	t.Helper()
	const cid = "a6e00000-0000-4000-8100-000000000091"
	query := "?canvasId=" + cid
	f.request(t, "PUT", "/api/v1/canvases/"+cid, map[string]string{"name": "制作组"}, f.token, 201)
	in := f.input("a6e00000-0000-4000-8100-000000000092", "harness-image-crew 车站分镜三张", nil)
	in.ImageCrew = true
	in.MediaOptions.Context = &canvas.AgentContext{CanvasID: cid}
	in.MediaOptions.PermissionMode = "manual"
	before := f.posts.Load()
	run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
	path := "/api/v1/agent/runs/" + run.ID
	t.Cleanup(func() { f.request(t, "POST", path+"/stop"+query, map[string]any{}, f.token, 200) })
	var detail agent.Detail
	var list struct{ Requests []agent.MediaRequest }
	media := "/api/v1/agent/canvases/" + cid + "/media"
	for deadline := time.Now().Add(35 * time.Second); time.Now().Before(deadline); time.Sleep(150 * time.Millisecond) {
		detail = imageHarnessJSON[agent.Detail](t, f, "GET", path+query, nil, 200)
		if detail.Run.FinishedAt != nil {
			t.Fatalf(
				"premature finish: %s %s steps=%s",
				detail.Run.Status,
				detail.Run.ErrorCode,
				mustJSON(detail.Steps),
			)
		}
		list = imageHarnessJSON[struct{ Requests []agent.MediaRequest }](t, f, "GET", media, nil, 200)
		if len(list.Requests) > 0 {
			break
		}
	}
	if len(detail.Delegations) != 2 || len(list.Requests) != 3 || f.posts.Load() != before {
		t.Fatalf(
			"unexpected crew, requests or charges: %d %d %d",
			len(detail.Delegations),
			len(list.Requests),
			f.posts.Load()-before,
		)
	}
	owners := map[string]string{"main": run.ID}
	for _, d := range detail.Delegations {
		if d.Run.Status != "succeeded" || d.Direction == "" || d.Run.ParentRunID == nil ||
			*d.Run.ParentRunID != run.ID ||
			d.ChildRunID != d.Run.ID ||
			d.Run.SessionID == run.SessionID {
			t.Fatal("missing isolated crew result")
		}
		owners[d.Run.AgentID] = d.Run.ID
	}
	if len(owners) != 3 {
		t.Fatal("duplicate department")
	}
	if !strings.Contains(mustJSON(detail.Steps), "image_crew_directions_required") {
		t.Fatal("early proposal was not rejected")
	}
	var adopted []agent.Artifact
	imageHarnessMust(t, f.service.DB.ORM.Where("run_id=? AND session_id=?", run.ID, run.SessionID).Find(&adopted).Error)
	if len(adopted) != 2 || adopted[0].Content == adopted[1].Content {
		t.Fatal("director must receive exactly two distinct outputs")
	}
	for _, artifact := range adopted {
		path := "/api/v1/agent/artifacts/" + artifact.ID
		f.request(t, "GET", path+query, nil, f.token, 200)
		f.request(t, "GET", path+query, nil, f.other, 404)
		f.request(t, "GET", path, nil, f.token, 404)
	}
	for _, d := range detail.Delegations {
		var private agent.Artifact
		imageHarnessMust(t, f.service.DB.ORM.First(&private, "run_id=?", d.Run.ID).Error)
		f.request(t, "GET", "/api/v1/agent/artifacts/"+private.ID+query, nil, f.token, 404)
	}
	for _, m := range list.Requests {
		if m.CrewRunID == nil || owners[m.CrewAgentID] != *m.CrewRunID || m.RunID != run.ID ||
			m.GenerationTaskID != nil ||
			!strings.HasPrefix(m.Prompt, "station "+m.CrewAgentID) {
			t.Fatal("invalid shot attribution")
		}
		for _, d := range detail.Delegations {
			if !strings.Contains(m.Prompt, d.Direction) {
				t.Fatal("direction missing from approval prompt")
			}
		}
		delete(owners, m.CrewAgentID)
	}
	f.request(t, "GET", media, nil, f.other, 404)
	in.ImageCrew = false
	f.request(t, "POST", "/api/v1/agent/runs", in, f.token, 409)
}
