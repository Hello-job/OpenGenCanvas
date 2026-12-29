package httpapitest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
)

const creativeFixtureScript = "第一场，车站。迟暮说：车还没来。"
const creativeFixtureTitle = "同名草稿.md"

func TestAgentOrchestrationCreativeHTTP(t *testing.T) {
	user, cid := "creative-delegation-http", "a6e00000-0000-4000-8000-000000000074"
	f := newOrchestrationHTTP(t, user, cid, creativeDelegationFixture)
	start := func(requestID, prompt string) agent.Detail {
		t.Helper()
		input := agent.Input{RequestID: requestID, ModelID: f.modelID, ModelRevision: "chat-v1:1", Text: prompt,
			MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{CanvasID: cid}}}
		var run agent.Run
		if err := json.Unmarshal(f.request("POST", "/api/v1/agent/runs", input, 202).Body.Bytes(), &run); err != nil {
			t.Fatal(err)
		}
		return waitOrchestrationHTTP(t, f.request, "/api/v1/agent/runs/"+run.ID+"?canvasId="+cid, "succeeded")
	}
	start("a6e00000-0000-4000-8000-000000000075", "保存另一会话的测试资料")
	detail := start("a6e00000-0000-4000-8000-000000000076", "给我的短剧做三个人物小传，并拆第一场分镜。")
	if len(detail.Delegations) != 2 || detail.Delegations[0].Run.AgentID != "character_design" ||
		detail.Delegations[1].Run.AgentID != "storyboard" {
		t.Fatal("expected exactly one child for each stage", mustJSON(detail.Delegations))
	}
	assertCreativeDrafts(t, f, detail, cid)
	var media int64
	if err := f.db.ORM.Model(&agent.MediaRequest{}).
		Where("user_id=?", user).
		Count(&media).
		Error; err != nil ||
		media != 0 {
		t.Fatal("a text delegation produced a media request", media, err)
	}
	t.Log("Formal HTTP, Pi, River and PostgreSQL exercised both roles and immutable drafts with simulated model output")
	if os.Getenv("AGENT_CREATIVE_DELEGATION_UI") != "" {
		registerAgentScopeUI(t, f.router, f.db, f.accounts, f.models, f.service, f.canvases,
			user, f.password, cid, cid, detail.Run.SessionID)
	}
}

func assertCreativeDrafts(t *testing.T, f orchestrationHTTP, detail agent.Detail, cid string) {
	t.Helper()
	var outputs []agent.Artifact
	if err := f.db.ORM.Where("run_id=? AND title=?", detail.Run.ID, creativeFixtureTitle).
		Order("created_at").Find(&outputs).Error; err != nil {
		t.Fatal(err)
	}
	if len(outputs) != 2 || outputs[0].ID == outputs[1].ID ||
		!strings.Contains(outputs[0].Content, "迟暮（C1）") || !strings.Contains(outputs[0].Content, "人物关系") ||
		strings.Contains(outputs[0].Content, "试图覆盖现有草稿") ||
		!strings.Contains(outputs[1].Content, "车还没来") {
		t.Fatal("drafts with the same name must remain independent after replay", outputs)
	}
	for i, child := range detail.Delegations {
		if child.Run.Status != "succeeded" || child.ProjectID != nil || child.DraftArtifactID != nil {
			t.Fatal("wrong public child state", child.Run.Status, child.ProjectID, child.DraftArtifactID)
		}
		var private []agent.Artifact
		if err := f.db.ORM.Where("run_id=? AND session_id=?", child.Run.ID, child.Run.SessionID).
			Find(&private).Error; err != nil {
			t.Fatal(err)
		}
		if len(private) != 1 || private[0].ID == outputs[i].ID || private[0].Content != outputs[i].Content {
			t.Fatal("private draft must survive unchanged and adoption must append a new artifact", private)
		}
		f.request("GET", "/api/v1/agent/artifacts/"+private[0].ID+"?canvasId="+cid, nil, 404)
		f.request("GET", "/api/v1/agent/artifacts/"+outputs[i].ID, nil, 404)
		f.request("GET", "/api/v1/agent/artifacts/"+outputs[i].ID+"?canvasId="+cid, nil, 200)
	}
	if !strings.Contains(mustJSON(detail.Steps), "agent_not_found") ||
		!strings.Contains(mustJSON(detail.Delegations[0].Steps), "creative_draft_already_submitted") {
		t.Fatal("missing rejection for foreign session source or replacement draft")
	}
}

func creativeDelegationFixture(db *database.DB) *http.Client {
	return &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Messages []struct {
				Role    string          `json:"role"`
				Content json.RawMessage `json:"content"`
			} `json:"messages"`
			Tools []struct {
				Function struct {
					Name       string `json:"name"`
					Parameters struct {
						Properties map[string]any `json:"properties"`
					} `json:"parameters"`
				} `json:"function"`
			} `json:"tools"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		turn, calls := "", 0
		for _, m := range body.Messages {
			if m.Role == "user" {
				turn, calls = "", 0
				if json.Unmarshal(m.Content, &turn) != nil {
					turn = string(m.Content)
				}
			}
			if m.Role == "tool" {
				calls++
			}
		}
		if len(body.Tools) == 1 && body.Tools[0].Function.Name == "submit_short_drama_draft" {
			if _, character := body.Tools[0].Function.Parameters.Properties["characters"]; character {
				return creativeCharacterFixture(calls), nil
			}
			return creativeStoryboardFixture(turn, calls)
		}
		if strings.Contains(turn, "另一会话的测试资料") {
			if calls == 0 {
				return creativeFixtureResponse(calls, "save_creative_draft",
					map[string]any{"title": "另一会话", "content": "独立资料，不能传给另一个会话的子任务。"}), nil
			}
			return creativeFixtureResponse(calls, "", nil), nil
		}
		if !strings.Contains(mustJSON(body.Tools), "delegate_short_drama") {
			return nil, fmt.Errorf("creative role tool contract not exposed")
		}
		name, args, err := creativeMainFixture(db, calls)
		if err != nil {
			return nil, err
		}
		return creativeFixtureResponse(calls, name, args), nil
	})}
}

func creativeMainFixture(db *database.DB, calls int) (string, map[string]any, error) {
	switch calls {
	case 0:
		var source agent.Artifact
		err := db.ORM.Where("title=?", "另一会话").First(&source).Error
		return "delegate_short_drama", map[string]any{"role": "storyboard", "title": "越界资料",
			"brief": "这个会话不能读取合成的他会话资料。", "scriptArtifactId": source.ID}, err
	case 1, 2:
		return "delegate_short_drama", map[string]any{"role": "character_design", "title": creativeFixtureTitle,
			"brief": "设定三名主要人物及其关系，场景在车站。"}, nil
	case 3, 4, 7:
		var delegation agent.Delegation
		err := db.ORM.Where("project_id IS NULL").Order("created_at DESC").First(&delegation).Error
		return "adopt_short_drama_draft", map[string]any{"delegationId": delegation.ID}, err
	case 5:
		return "save_creative_draft", map[string]any{"title": "第一场剧本", "content": creativeFixtureScript}, nil
	case 6:
		var script, cast agent.Artifact
		if err := db.ORM.Where("title=?", "第一场剧本").First(&script).Error; err != nil {
			return "", nil, err
		}
		if err := db.ORM.Where("session_id=? AND title=?", script.SessionID, creativeFixtureTitle).
			First(&cast).Error; err != nil {
			return "", nil, err
		}
		return "delegate_short_drama", map[string]any{"role": "storyboard", "title": creativeFixtureTitle,
			"brief": "第一场分镜", "scriptArtifactId": script.ID, "sourceArtifactIds": []string{cast.ID}}, nil
	}
	return "", nil, nil
}

func creativeCharacterFixture(calls int) *http.Response {
	if calls > 1 {
		return creativeFixtureResponse(calls, "", nil)
	}
	biography := "迟暮等一个多年未见的亲人。"
	if calls == 1 {
		biography = "试图覆盖现有草稿"
	}
	return creativeFixtureResponse(calls, "submit_short_drama_draft", map[string]any{
		"characters": []map[string]string{
			{"id": "C1", "name": "迟暮", "biography": biography, "appearance": "深色风衣"},
			{"id": "C2", "name": "小林", "biography": "替迟暮保留车票。", "appearance": "白色短衫"},
			{"id": "C3", "name": "小雁", "biography": "默默看见两人交换车票。", "appearance": "红色围巾"},
		}, "relationships": "小林知道迟暮在等谁，小雁认得车票。",
	})
}

func creativeStoryboardFixture(turn string, calls int) (*http.Response, error) {
	if !strings.Contains(turn, creativeFixtureScript) || !strings.Contains(turn, "迟暮（C1）") {
		return nil, fmt.Errorf("the storyboard child did not receive the exact saved script and adopted cast")
	}
	if calls != 0 {
		return creativeFixtureResponse(calls, "", nil), nil
	}
	return creativeFixtureResponse(calls, "submit_short_drama_draft", map[string]any{
		"shots": []map[string]any{{"id": "S1", "scene": "车站", "framing": "近景", "action": "迟暮望向铁轨",
			"seconds": 5, "dialogue": "车还没来。", "referenceIds": []string{"C1"}}},
	}), nil
}

func creativeFixtureResponse(call int, name string, args map[string]any) *http.Response {
	if name == "" {
		return agentPromptFixtureResponse([]map[string]any{{"content": "本轮草稿处理完毕。"}}, "stop")
	}
	return agentPromptFixtureResponse([]map[string]any{{
		"tool_calls": []map[string]any{{"index": 0, "id": fmt.Sprintf("creative_%d", call), "type": "function",
			"function": map[string]any{"name": name, "arguments": mustJSON(args)}}},
	}}, "tool_calls")
}
