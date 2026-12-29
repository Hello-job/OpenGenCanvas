package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/models"
)

func exerciseAgentReasoning(t *testing.T, ctx context.Context, service *agent.Service,
	connectionID, token, other string,
	call func(string, string, any, string, bool, int) *httptest.ResponseRecorder,
) {
	t.Helper()
	enabled, window, output := true, 128000, 8192
	upstream := "deepseek-reasoning-fixture"
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens",
		ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
		AllowedReasoningEfforts: []string{"low", "high"}, ReasoningEffort: "low"}
	model, err := service.Models.SaveModel(ctx, "", models.ModelInput{ConnectionID: connectionID,
		TemplateID: models.ChatTemplateID, Name: "思考强度测试", Enabled: &enabled,
		UpstreamModel: &upstream, ChatConfig: &config})
	if err != nil {
		t.Fatal(err)
	}
	publishScenarioModel(t, service.Models, model.ID)
	var catalog struct {
		Models []models.ChatModel `json:"models"`
	}
	data := call("GET", "/api/v1/agent/models", nil, token, true, 200).Body.Bytes()
	if err := json.Unmarshal(data, &catalog); err != nil {
		t.Fatal(err)
	}
	var revision string
	for _, item := range catalog.Models {
		if item.ID == model.ID {
			revision = item.Revision
			if len(item.AllowedReasoningEfforts) != 2 || item.ReasoningEffort != "low" {
				t.Fatal("public reasoning capabilities missing")
			}
		}
	}
	if revision == "" {
		t.Fatal("reasoning model missing")
	}
	input := agent.Input{RequestID: "b6e00000-0000-4000-8000-000000000011", ModelID: model.ID,
		ModelRevision: revision, Text: "检查思考强度",
		MediaOptions: &agent.MediaOptions{PermissionMode: "manual", ReasoningEffort: "max"}}
	call("POST", "/api/v1/agent/runs", input, token, true, 400)
	var count int64
	err = service.DB.ORM.Model(&agent.Run{}).Where("request_id = ?", input.RequestID).Count(&count).Error
	if err != nil || count != 0 {
		t.Fatal("invalid reasoning left a run", err)
	}
	input.MediaOptions.ReasoningEffort = "high"
	var run agent.Run
	data = call("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes()
	if err := json.Unmarshal(data, &run); err != nil {
		t.Fatal(err)
	}
	if run.MediaOptions.ReasoningEffort != "high" {
		t.Fatal("choice missing from receipt")
	}
	var repeated agent.Run
	json.Unmarshal(call("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(), &repeated)
	if repeated.ID != run.ID {
		t.Fatal("reasoning replay created a second run")
	}
	input.MediaOptions.ReasoningEffort = "low"
	call("POST", "/api/v1/agent/runs", input, token, true, 409)
	call("GET", "/api/v1/agent/sessions/"+run.SessionID, nil, other, true, 404)
	session, _, err := service.Session(ctx, "media-test-user", run.SessionID)
	if err != nil || session.MediaOptions.ReasoningEffort != "high" {
		t.Fatal("choice not persisted", err)
	}
	// An administrator edit after acceptance cannot change the running request.
	config.AllowedReasoningEfforts, config.ReasoningEffort = []string{"low"}, "low"
	_, err = service.Models.SaveModel(ctx, model.ID, models.ModelInput{
		Version: model.Version, ConnectionID: connectionID, TemplateID: models.ChatTemplateID,
		Name: model.Name, Enabled: &enabled, ChatConfig: &config,
	})
	if err != nil {
		t.Fatal(err)
	}
	client := service.Client
	defer func() { service.Client = client }()
	posts := 0
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts++
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		thinking, _ := body["thinking"].(map[string]any)
		if body["reasoning_effort"] != "high" || thinking["type"] != "enabled" {
			t.Error("frozen user reasoning not dispatched", body["reasoning_effort"])
		}
		data := "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"已检查\"},\"finish_reason\":null}]}\n\n" +
			"data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}},
			Body: io.NopCloser(strings.NewReader(data))}, nil
	})}
	if err := service.Execute(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if posts != 1 {
		t.Fatal("unexpected billable request count", posts)
	}
}
