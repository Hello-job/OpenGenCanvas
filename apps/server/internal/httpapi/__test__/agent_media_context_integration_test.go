package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func exerciseAgentMediaContext(
	t *testing.T,
	ctx context.Context,
	service *agent.Service,
	catalog *storefront.Service,
	request func(string, string, any, string, bool, int) *httptest.ResponseRecorder,
	startQueue func(context.Context) error,
	token, chatID string,
) {
	t.Helper()
	enabled := true
	connection, err := catalog.SaveConnection(ctx, "", models.ConnectionInput{Name: "Agent media context fixture",
		Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "fixture-media-key", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	image, err := catalog.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID,
		TemplateID: "apimart:flux-2-pro", Name: "Media context fixture", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	publishScenarioModel(t, catalog, image.ID)
	available, err := catalog.Public(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var selection agent.MediaSelection
	for _, model := range available {
		if model.ID == image.ID && model.CanGenerate {
			selection = agent.MediaSelection{
				ID:              model.ID,
				Revision:        model.Revision,
				ImageParameters: &agent.ImageParameters{Resolution: "2MP", Ratio: "16:9"},
			}
		}
	}
	if selection.ID == "" {
		t.Fatal("fixture image model must be selectable")
	}

	var calls atomic.Int32
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		body, err := io.ReadAll(req.Body)
		if err != nil {
			return nil, err
		}
		if !bytes.Contains(body, []byte("Media context fixture")) || !bytes.Contains(body, []byte("2MP")) ||
			bytes.Contains(body, []byte(`\"options\":[`)) || bytes.Contains(body, []byte(`\"variants\":[`)) {
			return nil, errors.New("expected selected model settings without the catalog")
		}
		switch calls.Add(1) {
		case 1:
			var payload struct {
				Tools []struct{ Function struct{ Name string } }
			}
			if err := json.Unmarshal(body, &payload); err != nil {
				return nil, err
			}
			names := make(map[string]bool)
			for _, tool := range payload.Tools {
				names[tool.Function.Name] = true
			}
			if !names["ogc_create_media"] || !names["ogc_create_media_batch"] ||
				names["ogc_read_canvas"] || names["ogc_propose_edits"] || names["ogc_arrange_canvas"] {
				return nil, errors.New("unexpected media or canvas tools for a standalone request")
			}
			if bytes.Contains(body, []byte("4MP")) {
				return nil, errors.New("unrequested resolution leaked into the initial prompt")
			}
			args := mustJSON(
				map[string]any{
					"modelId":    selection.ID,
					"field":      "resolution",
					"parameters": map[string]any{"ratio": "16:9"},
				},
			)
			delta := map[string]any{"tool_calls": []any{map[string]any{
				"index": 0, "id": "lookup_resolution", "type": "function",
				"function": map[string]any{"name": "list_available_models", "arguments": args},
			}}}
			return agentPromptFixtureResponse([]map[string]any{delta}, "tool_calls"), nil
		case 2:
			if !bytes.Contains(body, []byte("4MP")) || !bytes.Contains(body, []byte(`\"field\":\"resolution\"`)) {
				return nil, errors.New("missing requested resolution values in the tool reply")
			}
			return agentPromptFixtureResponse([]map[string]any{{"content": "已核对可用清晰度。"}}, "stop"), nil
		default:
			return nil, errors.New("unexpected model call")
		}
	})}
	if err := startQueue(ctx); err != nil {
		t.Fatal(err)
	}
	var run agent.Run
	input := agent.Input{RequestID: "dff02000-0000-4000-8000-000000000001", ModelID: chatID, ModelRevision: "chat-v1:1",
		Text: "这款图片模型的 16:9 支持哪些清晰度？", MediaOptions: &agent.MediaOptions{
			PermissionMode: "manual", ImageModels: &[]agent.MediaSelection{selection},
		}}
	if err := json.Unmarshal(
		request("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(),
		&run,
	); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(10 * time.Second)
	for {
		var detail agent.Detail
		if err := json.Unmarshal(
			request("GET", "/api/v1/agent/runs/"+run.ID, nil, token, false, 200).Body.Bytes(),
			&detail,
		); err != nil {
			t.Fatal(err)
		}
		if detail.Run.Status == "succeeded" && calls.Load() == 2 {
			return
		}
		if (detail.Run.Status != "queued" && detail.Run.Status != "running") || time.Now().After(deadline) {
			t.Fatalf(
				"media spec lookup did not complete: status=%s error=%s calls=%d",
				detail.Run.Status,
				detail.Run.ErrorCode,
				calls.Load(),
			)
		}
		time.Sleep(30 * time.Millisecond)
	}
}
