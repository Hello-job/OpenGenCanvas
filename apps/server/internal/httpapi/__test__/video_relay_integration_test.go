package httpapitest

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/riverqueue/river"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

func testRelayVideoModes(t *testing.T, media *generation.Service, request videoPricingRequest,
	model models.PublicModel, scopeID, assetID string) {
	t.Helper()
	prior := media.InputBaseURL
	media.InputBaseURL = "http://127.0.0.1:3030"
	defer func() { media.InputBaseURL = prior }()
	if len(model.VideoTaskModes) != 3 {
		t.Fatal("missing native mode capability")
	}
	const path = "/api/v1/tools/video-generator/tasks"
	in := generation.VideoToolInput{ScopeID: scopeID, RequestID: models.NewID(),
		ModelID: model.ID, TemplateRevision: model.Revision,
		Prompt: "local mode edit", VideoMode: "edit",
		Parameters:         map[string]any{"ratio": "16:9", "resolution": "720p", "duration": 5, "audio": false},
		InputVideoAssetIDs: []string{assetID}}
	request("POST", path, in, "user", 400)
	in.Parameters["ratio"] = "adaptive"
	in.Parameters["duration"] = 6
	request("POST", path, in, "user", 400)
	in.VideoMode = "draft"
	request("POST", path, in, "user", 400)
	for _, mode := range []string{"edit", "extend"} {
		in.RequestID = models.NewID()
		in.VideoMode = mode
		in.Prompt = "local mode " + mode
		in.Parameters["duration"] = map[string]int{"edit": 5, "extend": 6}[mode]
		var task generation.Task
		mustProvider(t, json.Unmarshal(request("POST", path, in, "user", 201), &task))
		in.VideoMode = ""
		request("POST", path, in, "user", 409)
		worker := &generation.Worker{Service: media}
		for range 4 {
			_ = worker.Work(context.Background(), &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
		}
		raw := request("GET", path+"/"+task.ID+"?scopeId="+scopeID, nil, "user", 200)
		mustProvider(t, json.Unmarshal(raw, &task))
		if task.Status != "succeeded" || task.Billing == nil || task.Billing.State != "settled" ||
			strings.Contains(string(raw), "staged.mp4") {
			t.Fatalf("%s job status %s (%s)", mode, task.Status, string(raw))
		}
	}
}
