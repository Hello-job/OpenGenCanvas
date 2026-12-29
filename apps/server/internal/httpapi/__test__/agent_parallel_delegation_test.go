package httpapitest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/database"
)

// Neither simulated model can return until both independent calls have arrived.
// This fails for a queue that creates two children but runs only one at a time.
func TestAgentOrchestrationCreativeParallelHTTP(t *testing.T) {
	arrived := make(chan string, 2)
	release := make(chan struct{})
	f := newOrchestrationHTTP(t, "parallel-creative", "bb900000-0000-4000-8000-000000000074",
		func(db *database.DB) *http.Client {
			return &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
				var body struct {
					Messages []struct{ Role string }
					Tools    []struct {
						Function struct {
							Name       string
							Parameters struct{ Properties map[string]any }
						}
					}
				}
				if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
					return nil, err
				}
				n := 0
				for _, m := range body.Messages {
					if m.Role == "tool" {
						n++
					}
				}
				if len(body.Tools) == 1 && body.Tools[0].Function.Name == "submit_short_drama_draft" {
					if n > 0 {
						return creativeFixtureResponse(n, "", nil), nil
					}
					_, cast := body.Tools[0].Function.Parameters.Properties["characters"]
					if cast {
						arrived <- "character_design"
					} else {
						arrived <- "storyboard"
					}
					select {
					case <-release:
					case <-req.Context().Done():
						return nil, req.Context().Err()
					}
					if cast {
						return creativeCharacterFixture(0), nil
					}
					return creativeFixtureResponse(0, "submit_short_drama_draft", map[string]any{
						"shots": []map[string]any{{
							"id": "S1", "scene": "车站", "framing": "近景", "action": "看向轨道", "seconds": 4,
						}},
					}), nil
				}
				switch n {
				case 0:
					return creativeFixtureResponse(n, "save_creative_draft", map[string]any{
						"title": "并行来源", "content": creativeFixtureScript,
					}), nil
				case 1:
					var script agent.Artifact
					if err := db.ORM.First(&script, "title=?", "并行来源").Error; err != nil {
						return nil, err
					}
					var calls []map[string]any
					for i, role := range []string{"character_design", "storyboard"} {
						args := map[string]any{"role": role, "title": role, "brief": "按已定剧本独立完成"}
						if i == 1 {
							args["scriptArtifactId"] = script.ID
						}
						calls = append(calls, map[string]any{
							"index": i, "id": "parallel_" + role, "type": "function",
							"function": map[string]any{
								"name": "delegate_short_drama", "arguments": mustJSON(args)}})
					}
					return agentPromptFixtureResponse([]map[string]any{{"tool_calls": calls}}, "tool_calls"), nil
				case 3, 4:
					var d agent.Delegation
					title := []string{"character_design", "storyboard"}[n-3]
					if err := db.ORM.First(&d, "title=?", title).Error; err != nil {
						return nil, err
					}
					return creativeFixtureResponse(n, "adopt_short_drama_draft", map[string]any{
						"delegationId": d.ID,
					}), nil
				case 5:
					return creativeFixtureResponse(n, "", nil), nil
				default:
					return nil, fmt.Errorf("partial tool results on resume: %d", n)
				}
			})}
		})
	input := agent.Input{
		RequestID: "bb900000-0000-4000-8000-000000000076", ModelID: f.modelID,
		ModelRevision: "chat-v1:1", Text: "短剧分镜与角色独立委派。",
	}
	var root agent.Run
	if err := json.Unmarshal(f.request("POST", "/api/v1/agent/runs", input, 202).Body.Bytes(), &root); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/agent/runs/" + root.ID
	func() {
		defer close(release)
		roles := map[string]bool{}
		for i := 0; i < 2; i++ {
			select {
			case name := <-arrived:
				roles[name] = true
			case <-time.After(15 * time.Second):
				t.Fatal("model calls did not overlap", roles)
			}
		}
		var d agent.Detail
		if err := json.Unmarshal(f.request("GET", path, nil, 200).Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		if len(roles) != 2 || d.Run.Status != "waiting_external" || len(d.Delegations) != 2 ||
			d.Delegations[0].Run.Status != "running" || d.Delegations[1].Run.Status != "running" {
			t.Fatal("did not observe both live children under a single waiting parent")
		}
	}()
	detail := waitOrchestrationHTTP(t, f.request, path, "succeeded")
	var persisted agent.Run
	if err := f.db.ORM.First(&persisted, "id=?", root.ID).Error; err != nil {
		t.Fatal(err)
	}
	if len(detail.Delegations) != 2 || persisted.ExecutionGeneration != 1 {
		t.Fatal("unexpected duplicate dispatch or resume")
	}
	for _, child := range detail.Delegations {
		if child.Run.Status != "succeeded" {
			t.Fatal("incomplete child", child.Run.AgentID)
		}
	}
}
