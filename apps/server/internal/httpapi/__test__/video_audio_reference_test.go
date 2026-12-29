package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
)

func manifestAudioReferenceResponse(t *testing.T, req *http.Request) (*http.Response, error) {
	t.Helper()
	if req.Header.Get("Authorization") != "Bearer audio-reference-fixture" {
		t.Fatal("missing frozen audio fixture credentials")
	}
	respond := func(body string) *http.Response {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}
	}
	switch req.URL.Path {
	case "/upload":
		b, err := io.ReadAll(req.Body)
		if err != nil || !bytes.Equal(b, voiceWAV(1)) || req.Header.Get("Content-Type") != "audio/wav" {
			t.Fatalf("invalid audio upload: %d %v", len(b), err)
		}
		return respond(`{"id":812}`), nil
	case "/generate":
		if err := req.ParseForm(); err != nil || req.Form.Get("sound") != "812" ||
			req.Form.Get("engine") != "fixture-video" {
			t.Fatalf("invalid generate request: %v %v", req.Form, err)
		}
		return respond(`{"url":"https://cdn.example.com/result.mp4","data":{"final_unit_deduction":"8.5"}}`), nil
	default:
		t.Fatal("unexpected upstream endpoint", req.URL)
		return nil, nil
	}
}

func testVideoAudioReference(t *testing.T, media *generation.Service, store *storage.Store, req videoPricingRequest) {
	t.Helper()
	ctx := context.Background()
	const actor = "video-tool-test-user"
	const scopeID = "personal:" + actor
	const audioID = "c5c6dc4d-5ece-4fe2-85d0-6b64dca9a81b"
	a, err := store.PutAudioObject(ctx, nil, audioID, voiceWAV(1))
	mustProvider(t, err)
	row := generation.Asset{ID: audioID, ScopeID: scopeID, UserID: actor, StorageBackend: a.Backend,
		StorageKey: a.Key, ContentType: a.MIME, ByteSize: a.Size}
	mustProvider(t, media.DB.ORM.Table("audio_assets").Create(&row).Error)
	model := createAudioReferenceModel(t, req)
	in := credits.QuoteInput{ScopeID: scopeID, ModelID: model.ID, TemplateRevision: model.Revision,
		Parameters: map[string]any{}, Prompt: "from sound", InputAudioAssetIDs: []string{audioID}}
	estimate := credits.EstimateInput{Input: in, ReferenceCount: imagePtr(0)}
	req("POST", "/api/v1/credit-estimates", estimate, "user", 200)
	estimate.Input.ScopeID = "personal:video-tool-test-other"
	req("POST", "/api/v1/credit-estimates", estimate, "other", 404)
	taskInput := generation.VideoToolInput{ScopeID: scopeID, ModelID: model.ID, TemplateRevision: model.Revision,
		RequestID: "eb7f3437-8d8e-45e6-a876-f28d70c977e4", Prompt: in.Prompt,
		Parameters: in.Parameters, InputAudioAssetIDs: []string{audioID}}
	const path = "/api/v1/tools/video-generator/tasks"
	other := taskInput
	other.ScopeID = "personal:video-tool-test-other"
	req("POST", path, other, "other", 404)
	var task generation.Task
	mustProvider(t, json.Unmarshal(req("POST", path, taskInput, "user", 201), &task))
	worker := &generation.Worker{Service: media}
	for range 4 {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	var reuse generation.VideoToolReuse
	reuseData := req("GET", path+"/"+task.ID+"/input?scopeId="+scopeID, nil, "user", 200)
	mustProvider(t, json.Unmarshal(reuseData, &reuse))
	if reuse.Task.Status != "succeeded" || len(reuse.AudioReferences) != 1 || reuse.AudioReferences[0].ID != audioID {
		t.Fatalf("audio input and archive: %+v", reuse)
	}
	// Same model and upstream protocol, new channel tariff based on the returned units.
	req("PUT", "/api/v1/admin/credits/prices/"+model.ID, credits.PriceInput{
		Version: 1, TemplateRevision: model.Revision, Rules: []credits.Rule{{
			Unit: "expression", Rate: "0", Reserve: "3000000", Program: &metering.Program{Plugin: "receipt",
				Formula: "usage_units * 0.25"},
		}}}, "admin", 200)
	taskInput.RequestID = "fb7f3437-8d8e-45e6-a876-f28d70c977e4"
	var dynamic generation.Task
	mustProvider(t, json.Unmarshal(req("POST", path, taskInput, "user", 201), &dynamic))
	for range 4 {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: dynamic.ID}})
	}
	var billed generation.VideoToolReuse
	body := req("GET", path+"/"+dynamic.ID+"/input?scopeId="+scopeID, nil, "user", 200)
	mustProvider(t, json.Unmarshal(body, &billed))
	receipt := billed.Task.Billing
	if receipt == nil || receipt.Consumed == nil || *receipt.Consumed != "2125000" ||
		receipt.State != "settled" || bytes.Contains(body, []byte("usage_units")) {
		t.Fatalf("video usage did not settle or leaked internal meters: %+v", receipt)
	}

}

func createAudioReferenceModel(t *testing.T, req videoPricingRequest) models.PublicModel {
	t.Helper()
	const adminPath = "/api/v1/admin/"
	var conn models.Connection
	mustProvider(t, json.Unmarshal(req("POST", adminPath+"connections", models.ConnectionInput{
		Name: "Reference audio fixture", Provider: "openai-compatible",
		BaseURL: "https://audio-reference.example",
		APIKey:  "audio-reference-fixture", Enabled: imagePtr(true),
	}, "admin", 200), &conn))
	var saved models.Published
	mustProvider(t, json.Unmarshal(req("POST", adminPath+"models", models.ModelInput{TemplateID: "custom:video",
		ConnectionID: conn.ID, Name: "Audio reference video", Enabled: imagePtr(true),
		CustomMedia: &models.CustomMedia{Protocol: "manifest", UpstreamModel: "fixture-video",
			Source: "fixture", PromptLimit: 2000, Parameters: []models.CustomMediaParameter{},
			Manifest: &models.Manifest{Version: 1, SubmitPath: "/generate", SubmitEncoding: "form",
				ModelField: "engine", PromptField: "prompt", ResultPath: "url", AudioField: "sound",
				Meters: []metering.Field{{Key: "usage_units", Path: "data.final_unit_deduction", Unit: "credit"}},
				AudioUpload: &models.ManifestUpload{Path: "/upload", Encoding: "binary", Field: "file",
					ResultPath: "id", ResultKind: "id"}}},
	}, "admin", 200), &saved))
	model := videoPriceItem(t, req, saved.ID).Model
	req("PUT", adminPath+"credits/prices/"+model.ID, credits.PriceInput{TemplateRevision: model.Revision,
		Rules: []credits.Rule{{Unit: "request", Rate: "12345"}}}, "admin", 200)
	listed := listVideoPrice(t, req, model.ID)
	if !listed.SupportsAudioReference {
		t.Fatal("missing catalog capability")
	}
	return listed
}
