package httpapitest

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
)

// Extends the same isolated PostgreSQL/API/real Node fixture used by the legacy
// protocol test. Only the supplier HTTP transport is synthetic.
func testDirectorConversation(t *testing.T, ctx context.Context, db *database.DB, service *agent.Service, canvases *canvas.Service, model models.Published, template canvas.DirectorDeskNodeDocument, request func(string, string, any, string, int) []byte, token, other string) {
	t.Helper()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(db.ORM.Model(&models.Published{}).Where("id=?", model.ID).Update("enabled", true).Error)
	uid := func(n int) string { return fmt.Sprintf("ce000000-0000-4000-8000-%012d", n) }
	cid, nid, page, sid := uid(1), uid(2), uid(3), uid(4)
	base := "/api/v1/canvases/" + cid
	historyPath := "/api/v1/agent/canvases/" + cid + "/directors/" + nid + "/conversation"
	request("PUT", base, map[string]string{"name": "导演台对话"}, token, 201)
	var lease canvas.Lease
	must(json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: page}, token, 200), &lease))
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	doc := template
	doc.Project.CameraShots = nil
	doc.Generation = nil
	data := canvas.Data{Prompt: "搭建宴会厅", Director: &doc}
	node := canvas.Node{ID: nid, Type: "director", Name: "3D 导演台", SchemaVersion: 1, Position: canvas.Point{X: 300, Y: 200}, Size: canvas.Size{Width: 420, Height: 236}, Data: data}
	request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(5), Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}, token, 200)
	request("GET", historyPath, nil, "", 401)
	request("GET", historyPath, nil, other, 404)
	var conversation agent.DirectorConversation
	must(json.Unmarshal(request("GET", historyPath, nil, token, 200), &conversation))
	if conversation.SessionID != "" || len(conversation.Turns) != 0 {
		t.Fatal("read created conversation")
	}
	var posts atomic.Int64
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		raw, _ := io.ReadAll(req.Body)
		var body struct {
			Tools []struct {
				Function struct {
					Name string `json:"name"`
				} `json:"function"`
			} `json:"tools"`
			Messages []map[string]json.RawMessage `json:"messages"`
		}
		must(json.Unmarshal(raw, &body))
		names := map[string]bool{}
		for _, tool := range body.Tools {
			names[tool.Function.Name] = true
		}
		if len(names) != 3 || !names["director_read_scene"] || !names["director_list_assets"] || !names["director_apply"] {
			t.Fatal("incorrect scoped tools", names)
		}
		lastUser, toolCount, user := -1, 0, ""
		for i, m := range body.Messages {
			if string(m["role"]) == `"user"` {
				lastUser = i
				user = string(m["content"])
				_ = json.Unmarshal(m["content"], &user)
				user = strings.Split(user, "\n最近未完成轮次")[0]
			}
		}
		for _, m := range body.Messages[lastUser+1:] {
			if string(m["role"]) == `"tool"` {
				toolCount++
			}
		}
		delta := map[string]any{}
		finish := "stop"
		call := func(id, name, args string) any {
			return map[string]any{"index": 0, "id": id, "type": "function", "function": map[string]any{"name": name, "arguments": args}}
		}
		if strings.Contains(user, "禁止工具") {
			delta["tool_calls"] = []any{call("forbidden", "ogc_create_media", `{}`)}
			finish = "tool_calls"
		} else if strings.Contains(user, "模拟失败") {
			delta["content"] = "输出未完成"
			finish = "length"
		} else if toolCount == 0 {
			delta["content"] = "我先查看场景和可用道具。"
			a := call("read", "director_read_scene", `{}`)
			b := call("assets", "director_list_assets", `{}`).(map[string]any)
			b["index"] = 1
			delta["tool_calls"] = []any{a, b}
			finish = "tool_calls"
		} else if toolCount == 2 {
			delta["content"] = "我会保留机位，补充宴会桌椅。"
			var inspected struct {
				Details struct {
					BaseRevision string                     `json:"base_revision"`
					Project      canvas.DirectorDeskProject `json:"project"`
				} `json:"details"`
			}
			for _, message := range body.Messages[lastUser+1:] {
				if string(message["role"]) == `"tool"` {
					var content string
					_ = json.Unmarshal(message["content"], &content)
					var value struct {
						Details struct {
							BaseRevision string                     `json:"base_revision"`
							Project      canvas.DirectorDeskProject `json:"project"`
						} `json:"details"`
					}
					_ = json.Unmarshal([]byte(content), &value)
					if value.Details.BaseRevision == "" {
						_ = json.Unmarshal([]byte(content), &value.Details)
					}
					if value.Details.BaseRevision != "" {
						inspected.Details = value.Details
					}
				}
			}
			if inspected.Details.BaseRevision == "" {
				t.Fatal("missing authoritative scene revision")
			}
			op := "add_prop"
			for _, object := range inspected.Details.Project.Objects {
				if object.ID == "banquet-table" {
					op = "update"
				}
			}
			commands := []any{map[string]any{"op": op, "ref": "banquet-table", "name": "宴会桌", "asset": "table", "at": []int{0, 0, -2}}, map[string]any{"op": op, "ref": "banquet-chair", "name": "椅子", "asset": "chair", "at": []int{2, 0, -2}}}
			if strings.Contains(user, "录制") {
				commands = append(commands, map[string]any{"op": "animate_camera", "ref": "camera-1", "seconds": 1, "keyframes": [][]float64{{0, 2.7, 9}, {0, 2, 7}}, "look_at": "character-a"})
			}
			if strings.Contains(user, "截图") {
				commands = append(commands, map[string]any{"op": "capture"})
			}
			if strings.Contains(user, "录制") {
				commands = append(commands, map[string]any{"op": "record"})
			}
			batch := string(mustJSON(map[string]any{"base_revision": inspected.Details.BaseRevision, "commands": commands}))
			delta["tool_calls"] = []any{call("prepare", "director_apply", batch)}
			finish = "tool_calls"
		} else {
			delta["content"] = "场景结果已就绪。"
		}
		stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}, "usage": map[string]int{"prompt_tokens": 100, "completion_tokens": 70, "total_tokens": 170}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
	})}
	revision := int64(1)
	save := func() {
		request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(100 + int(revision)), BaseRevision: revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &data}}}}}, token, 200)
		revision++
	}
	admit := func(prompt string, n int) agent.Run {
		doc.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
		doc.Generation = &canvas.DirectorGeneration{ConversationID: sid, RequestID: uid(n), ModelID: model.ID, ModelRevision: "chat-v1:1", DocumentUpdatedAt: doc.UpdatedAt, Prompt: prompt, Status: "pending"}
		data.Director = &doc
		save()
		in := agent.Input{RequestID: uid(n), ModelID: model.ID, ModelRevision: "chat-v1:1", Director: &agent.DirectorInput{CanvasID: cid, NodeID: nid, CanvasRevision: revision, SessionID: page, LeaseGeneration: lease.Generation, DocumentUpdatedAt: doc.UpdatedAt}}
		if n == 10 {
			must(db.ORM.Exec(`CREATE TRIGGER director_chat_queue_failure BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION director_queue_failure()`).Error)
			request("POST", "/api/v1/agent/runs", in, token, 500)
			for _, table := range []string{"agent_sessions", "agent_runs"} {
				var count int64
				field := "session_id"
				if table == "agent_sessions" {
					field = "id"
				}
				must(db.ORM.Table(table).Where(field+"=?", sid).Count(&count).Error)
				if count != 0 {
					t.Fatal("conversation admission partially committed", table)
				}
			}
			must(db.ORM.Exec(`DROP TRIGGER director_chat_queue_failure ON river_job`).Error)
		}
		var run agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", in, token, 202), &run))
		var same agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", in, token, 202), &same))
		if same.ID != run.ID {
			t.Fatal("receipt replay created a run")
		}
		return run
	}
	run := admit("搭建宴会厅", 10)
	must(service.Execute(ctx, run.ID))
	detail, e := service.Run(ctx, "director-task-user", run.ID, false)
	must(e)
	if detail.Run.Status != "succeeded" {
		t.Fatal("chat tool runtime failed", detail.Run.Status, detail.Run.ErrorCode)
	}
	if posts.Load() != 3 {
		t.Fatal("incorrect model loop", posts.Load())
	}
	data.Prompt = "下一轮未发送的草稿"
	save()
	path := "/api/v1/agent/requests/" + run.RequestID + "/director-preview"
	var preview agent.DirectorPreview
	must(json.Unmarshal(request("GET", path, nil, token, 200), &preview))
	if len(preview.Director.Project.Objects) != len(doc.Project.Objects)+2 {
		t.Fatal("prepared scene missing")
	}
	data.Director = preview.Director
	save()
	doc = *preview.Director
	var persisted canvas.Document
	persisted, e = canvases.Get(ctx, "director-task-user", cid)
	must(e)
	if persisted.Nodes[0].Data.Prompt != "下一轮未发送的草稿" {
		t.Fatal("result replaced draft")
	}
	must(json.Unmarshal(request("GET", historyPath, nil, token, 200), &conversation))
	if conversation.SessionID != sid || len(conversation.Turns) != 1 || !conversation.Turns[0].ResultReady {
		t.Fatal("history missing")
	}
	history := string(mustJSON(conversation))
	if !strings.Contains(history, "场景结果已就绪") || !strings.Contains(history, "director_read_scene") || strings.Contains(history, `"reasoningText":"private`) || strings.Contains(history, "fixture-secret") || strings.Contains(history, `"patch"`) || strings.Contains(history, `"project"`) {
		t.Fatal("unsafe or incomplete history", history)
	}
	before := posts.Load()
	request("GET", historyPath, nil, token, 200)
	if posts.Load() != before {
		t.Fatal("history read generated")
	}
	// Changed scene fails automatic application; inspect is explicitly read-only.
	doc.Project.Scene.BackgroundColor = "#123456"
	data.Director = &doc
	save()
	request("GET", path, nil, token, 409)
	request("GET", path+"?mode=inspect", nil, token, 200)
	request("GET", path+"?mode=inspect", nil, other, 404)
	followup := admit("再调整桌椅", 11)
	if followup.SessionID != run.SessionID || followup.Turn != 2 {
		t.Fatal("not a durable conversation")
	}
	must(service.Execute(ctx, followup.ID))
	failed := admit("模拟失败", 12)
	must(service.Execute(ctx, failed.ID))
	detail, e = service.Run(ctx, "director-task-user", failed.ID, false)
	must(e)
	if detail.Run.Status != "failed" || detail.Run.ErrorCode != "agent_output_limit" {
		t.Fatal("truncation succeeded", detail.Run.ErrorCode)
	}
	before = posts.Load()
	must(service.Execute(ctx, failed.ID))
	if posts.Load() != before {
		t.Fatal("failure retried automatically")
	}
	forbidden := admit("禁止工具", 13)
	must(service.Execute(ctx, forbidden.ID))
	detail, e = service.Run(ctx, "director-task-user", forbidden.ID, false)
	must(e)
	if detail.Run.Status != "failed" || detail.Run.ErrorCode != "agent_tool_not_allowed" {
		t.Fatal("director escaped tools", detail.Run.Status, detail.Run.ErrorCode)
	}
	must(json.Unmarshal(request("GET", historyPath, nil, token, 200), &conversation))
	if len(conversation.Turns) != 4 || conversation.Turns[2].Run.ErrorCode != "agent_output_limit" {
		t.Fatal("failure history lost")
	}
	// General-agent entry cannot take over a scoped director session.
	request("POST", "/api/v1/agent/runs", agent.Input{RequestID: uid(90), SessionID: sid, ExpectedRevision: 4, ModelID: model.ID, ModelRevision: "chat-v1:1", Text: "escape"}, token, 400)
	outputRun := admit("保留当前场景并截图", 14)
	must(service.Execute(ctx, outputRun.ID))
	outputPath := "/api/v1/agent/requests/" + outputRun.RequestID + "/director-preview"
	var outputPreview, replayPreview agent.DirectorPreview
	must(json.Unmarshal(request("GET", outputPath, nil, token, 200), &outputPreview))
	must(json.Unmarshal(request("GET", outputPath, nil, token, 200), &replayPreview))
	outputs := outputPreview.Director.Generation.Outputs
	if len(outputs) != 1 || outputs[0].Kind != "image" || outputs[0].Status != "pending" || replayPreview.Director.Generation.Outputs[0].ID != outputs[0].ID {
		t.Fatal("local output identity did not survive result recovery")
	}
	request("GET", outputPath, nil, other, 404)
	// Cancelling a prepared local output does not rerun the model or alter objects.
	before = posts.Load()
	doc = *outputPreview.Director
	doc.Generation.Outputs[0].Status = "dismissed"
	data.Director = &doc
	save()
	if posts.Load() != before {
		t.Fatal("output receipt created a model request")
	}
	originalGeneration := *doc.Generation
	originalSession := sid
	sid = uid(99)
	fresh := admit("新会话搭建场景", 91)
	if fresh.SessionID != sid || fresh.Turn != 1 {
		t.Fatal("new director conversation inherited another transcript")
	}
	must(service.Execute(ctx, fresh.ID))
	must(json.Unmarshal(request("GET", historyPath, nil, token, 200), &conversation))
	if conversation.SessionID != sid || len(conversation.Sessions) != 2 || len(conversation.Turns) != 1 {
		t.Fatal("missing current director conversation or history")
	}
	request("GET", historyPath+"?sessionId="+sid, nil, other, 404)
	request("GET", historyPath+"?sessionId="+uid(98), nil, token, 404)
	must(json.Unmarshal(request("GET", historyPath+"?sessionId="+originalSession, nil, token, 200), &conversation))
	if conversation.SessionID != originalSession || len(conversation.Turns) != 5 {
		t.Fatal("selecting a director conversation mixed turns")
	}
	doc.Generation = &originalGeneration
	save()
	if os.Getenv("DIRECTOR_PROMPT_UI") != "" {
		// Browser uses this modern scenario and the same actual model/tool runtime.
		must(canvases.Release(ctx, "director-task-user", cid, access))
		info := map[string]string{"email": "director-task-user@example.test", "password": "Director task fixture 123!", "canvasId": cid, "nodeId": nid, "modelId": model.ID}
		must(os.WriteFile(os.Getenv("DIRECTOR_PROMPT_UI_INFO"), []byte(mustJSON(info)), 0600))
	}
}
