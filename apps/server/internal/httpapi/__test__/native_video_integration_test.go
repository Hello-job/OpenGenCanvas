package httpapitest

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

const nativeVideoTestKey = "native-credential-fixture"

type nativeVideoFixture struct {
	arkCalls, veoCalls, arkPolls, veoPolls, finishedDeletes atomic.Int64
}

func nativeVideoFixtureResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}
}

func (f *nativeVideoFixture) respond(t *testing.T, req *http.Request) (*http.Response, error) {
	t.Helper()
	if req.URL.Host == "veo-native.example" {
		return f.respondVeo(t, req), nil
	}
	if req.Header.Get("Authorization") != "Bearer "+nativeVideoTestKey {
		t.Error("wrong frozen Ark key")
	}
	collection := "/api/v3/contents/generations/tasks"
	if req.URL.Path == collection && req.Method == http.MethodGet {
		return nativeVideoFixtureResponse(200, `{"items":[]}`), nil
	}
	if req.URL.Path == collection && req.Method == http.MethodPost {
		var input struct {
			Model   string
			Content []struct{ Text string }
		}
		if err := json.NewDecoder(req.Body).Decode(&input); err != nil ||
			input.Model != "doubao-seedance-1-5-pro-251215" || len(input.Content) != 1 {
			t.Error("invalid native Ark submission", err, input)
			return nativeVideoFixtureResponse(400, `{}`), nil
		}
		return nativeVideoFixtureResponse(200, `{"id":"`+input.Content[0].Text+`"}`), nil
	}
	if req.URL.Path == collection+"/ark-finished" {
		if req.Method == http.MethodDelete {
			f.finishedDeletes.Add(1)
			return nativeVideoFixtureResponse(204, ""), nil
		}
		return nativeVideoFixtureResponse(200, `{"id":"ark-finished","status":"succeeded",`+
			`"content":{"video_url":"https://cdn.example.com/result.mp4"}}`), nil
	}
	if req.URL.Path == collection+"/ark-cancel" {
		if req.Method == http.MethodDelete {
			if f.arkPolls.Load() == 0 {
				t.Error("Ark cancellation did not read the queued state first")
			}
			f.arkCalls.Add(1)
			return nil, errors.New("simulated lost cancel response")
		}
		f.arkPolls.Add(1)
		state := "queued"
		if f.arkCalls.Load() > 0 {
			state = "cancelled"
		}
		return nativeVideoFixtureResponse(200, `{"id":"ark-cancel","status":"`+state+`"}`), nil
	}
	t.Error("unexpected Ark endpoint or operation", req.Method, req.URL.Path)
	return nativeVideoFixtureResponse(404, `{}`), nil
}

func (f *nativeVideoFixture) respondVeo(t *testing.T, req *http.Request) *http.Response {
	t.Helper()
	if req.Header.Get("X-Goog-Api-Key") != nativeVideoTestKey || req.Header.Get("Authorization") != "" {
		t.Error("wrong frozen Veo authentication")
	}
	const model = "/v1beta/models/veo-3.1-generate-preview"
	const operation = "models/veo-3.1-generate-preview/operations/native-veo"
	switch {
	case req.Method == http.MethodGet && req.URL.Path == "/v1beta/models":
		return nativeVideoFixtureResponse(200, `{"models":[]}`)
	case req.Method == http.MethodPost && req.URL.Path == model+":predictLongRunning":
		var input struct {
			Instances  []map[string]string
			Parameters map[string]any
		}
		if err := json.NewDecoder(req.Body).Decode(&input); err != nil || len(input.Instances) != 1 ||
			input.Instances[0]["prompt"] != "veo-cancel" || input.Parameters["durationSeconds"] != float64(8) {
			t.Error("invalid native Veo submission", input, err)
		}
		return nativeVideoFixtureResponse(200, `{"name":"`+operation+`"}`)
	case req.Method == http.MethodPost && req.URL.Path == "/v1beta/"+operation+":cancel":
		f.veoCalls.Add(1)
		return nativeVideoFixtureResponse(204, "")
	case req.Method == http.MethodGet && req.URL.Path == "/v1beta/"+operation:
		if f.veoCalls.Load() == 0 {
			return nativeVideoFixtureResponse(200, `{"name":"`+operation+`","done":false}`)
		}
		f.veoPolls.Add(1)
		return nativeVideoFixtureResponse(200, `{"name":"`+operation+`","done":true,"error":{"code":1}}`)
	default:
		t.Error("unexpected Veo endpoint or operation", req.Method, req.URL.Path)
		return nativeVideoFixtureResponse(404, `{}`)
	}
}

type nativeVideoTasks struct{ ark, finished, veo generation.Task }

func prepareNativeVideoCancellation(t *testing.T, media *generation.Service,
	scopeID string, request func(string, string, any, string, int) []byte,
) nativeVideoTasks {
	t.Helper()
	var ark, veo models.PublicModel
	for _, fixture := range []struct {
		provider, host, template string
		model                    *models.PublicModel
	}{
		{"volcengine", "https://ark-native.example/api/v3", "volcengine:seedance-1.5-pro", &ark},
		{"gemini", "https://veo-native.example", "gemini:veo-3.1-compatible", &veo},
	} {
		input := models.ConnectionInput{Name: fixture.provider, Provider: fixture.provider, BaseURL: fixture.host,
			APIKey: nativeVideoTestKey, Enabled: imagePtr(true)}
		var conn models.Connection
		readNativeFixture(t, request("POST", "/api/v1/admin/connections", input, "admin", 200), &conn)
		if fixture.provider == "gemini" && conn.BaseURL != fixture.host+"/v1beta" {
			t.Fatal("native Gemini endpoint was not normalized")
		}
		var test models.TestResult
		readNativeFixture(t, request("POST", "/api/v1/admin/connections/"+conn.ID+"/test", map[string]any{
			"version": conn.Version,
		}, "admin", 200), &test)
		if !test.OK {
			t.Fatal("native connection read-only test failed", test.Code)
		}
		var publication models.Published
		readNativeFixture(t, request("POST", "/api/v1/admin/models", models.ModelInput{
			ConnectionID: conn.ID, TemplateID: fixture.template, Enabled: imagePtr(true),
		}, "admin", 200), &publication)
		publishScenarioModel(t, media.Models, publication.ID)
		var catalog struct{ Models []models.PublicModel }
		readNativeFixture(t, request("GET", "/api/v1/models", nil, "user", 200), &catalog)
		for _, model := range catalog.Models {
			if model.ID == publication.ID {
				*fixture.model = model
			}
		}
		if !fixture.model.CanGenerate {
			t.Fatal("native publication is not executable", fixture.provider)
		}
		if fixture.provider == "gemini" {
			input.Version, input.BaseURL = conn.Version, "https://generativelanguage.googleapis.com"
			request("PUT", "/api/v1/admin/connections/"+conn.ID, input, "admin", 400)
		}
	}
	var tasks nativeVideoTasks
	for _, fixture := range []struct {
		prompt, suffix string
		model          models.PublicModel
		task           *generation.Task
	}{
		{"ark-cancel", "c1", ark, &tasks.ark},
		{"ark-finished", "c2", ark, &tasks.finished},
		{"veo-cancel", "c3", veo, &tasks.veo},
	} {
		params := map[string]any{}
		for _, field := range fixture.model.Fields {
			params[field.Key] = field.Default
		}
		in := generation.VideoToolInput{RequestID: "f3a00000-0000-4000-8000-0000000000" + fixture.suffix,
			ModelID: fixture.model.ID, TemplateRevision: fixture.model.Revision,
			ScopeID: scopeID, Prompt: fixture.prompt, Parameters: params}
		path := "/api/v1/tools/video-generator/tasks"
		readNativeFixture(t, request("POST", path, in, "user", 201), fixture.task)
		w := &generation.Worker{Service: media}
		_ = w.Work(t.Context(), &river.Job[generation.Args]{Args: generation.Args{TaskID: fixture.task.ID}})
		get := path + "/" + fixture.task.ID + "?scopeId=" + scopeID
		readNativeFixture(t, request("GET", get, nil, "user", 200), fixture.task)
		if fixture.task.Status != "processing" || !fixture.task.CanCancel {
			t.Fatalf("native task not cancellable through normal entry: %v", fixture.task)
		}
		cancel := "/api/v1/media-tasks/" + fixture.task.ID + "/cancel"
		request("POST", cancel, nil, "other", 404)
		var first, replay generation.MediaTaskAction
		readNativeFixture(t, request("POST", cancel, nil, "user", 202), &first)
		readNativeFixture(t, request("POST", cancel, nil, "user", 202), &replay)
		if first.ID != replay.ID || first.Verified || replay.Verified {
			t.Fatal("cancellation confirmed before provider poll or duplicated")
		}
	}
	return tasks
}

func readNativeFixture(t *testing.T, raw []byte, dest any) {
	t.Helper()
	if strings.Contains(string(raw), nativeVideoTestKey) {
		t.Fatal("native channel key returned by HTTP API")
	}
	if err := json.Unmarshal(raw, dest); err != nil {
		t.Fatal(err)
	}
}

func checkNativeVideoCancellation(t *testing.T, tasks nativeVideoTasks, provider *nativeVideoFixture,
	scopeID string, request func(string, string, any, string, int) []byte,
) {
	t.Helper()
	for _, task := range []generation.Task{tasks.ark, tasks.veo} {
		current := waitForVideoAction(t, task, "confirmed", scopeID, request)
		if !current.MediaAction.Verified || current.ErrorCode != "generation_cancelled" ||
			current.Billing == nil || current.Billing.State != "uncertain" {
			t.Fatalf("native cancellation did not preserve execution and unresolved accounting: %+v", current)
		}
	}
	current := waitForVideoAction(t, tasks.finished, "completed", scopeID, request)
	if provider.arkCalls.Load() != 1 || provider.veoCalls.Load() != 1 || provider.veoPolls.Load() == 0 ||
		provider.finishedDeletes.Load() != 0 || current.Result == nil {
		t.Fatal("native cancellation resent the mutation, deleted a finished task, or lost its result")
	}
}
