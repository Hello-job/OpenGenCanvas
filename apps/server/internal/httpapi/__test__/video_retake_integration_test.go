package httpapitest

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

const retakeClipID = "40000400-6280-4c20-95a4-ab9b3ae36666"

func testVideoRetake(t *testing.T, media *generation.Service, request videoPricingRequest) {
	t.Helper()
	const base = "/api/v1/tools/video-generator/tasks"
	const scopeID = "personal:video-tool-test-user"
	const source = "b10e5352-d205-4da0-bb41-0b2f09b65ec1"
	const missingDuration = "c8664186-794a-49a9-b81a-038f3cd97e0b"
	media.InputBaseURL = "https://input.example.com"
	const requestID = "8a9b435d-dacb-4da9-b642-a35324d1efa3"
	bytes4s, err := os.ReadFile("../../storage/testdata/retake-four-seconds.mp4")
	mustProvider(t, err)
	bytes5s, err := os.ReadFile("../../storage/testdata/reference-five-seconds.mp4")
	mustProvider(t, err)
	archive := func(id string, data []byte) {
		t.Helper()
		stored, e := media.Storage.PutObject(t.Context(), nil, id, data, true)
		mustProvider(t, e)
		ref := generation.Asset{ID: id, ScopeID: scopeID, UserID: "video-tool-test-user",
			StorageBackend: stored.Backend,
			StorageKey:     stored.Key, ContentType: stored.MIME, ByteSize: stored.Size,
			Width: stored.Width, Height: stored.Height,
		}
		// Legacy duration is intentionally absent until first use.
		mustProvider(t, media.DB.ORM.Table("video_assets").Create(&ref).Error)
	}
	archive(source, bytes5s)
	archive(retakeClipID, bytes4s)
	archive(missingDuration, bytes.Replace(bytes5s, []byte("mvhd"), []byte("free"), 1))
	model := publishRetake(t, request)
	in := generation.VideoToolInput{ScopeID: scopeID, RequestID: requestID, ModelID: model.ID,
		TemplateRevision: model.Revision,
		Prompt:           "change the selected scene to a studio",
		Parameters:       map[string]any{"ratio": "16:9", "resolution": "720P"},
		InputAssetIDs:    []string{}, InputVideoAssetIDs: []string{retakeClipID},
		Retake: &generation.VideoRetake{SourceAssetID: source, StartMS: 500, EndMS: 4500}}
	var missingField map[string]any
	mustProvider(t, json.Unmarshal([]byte(mustJSON(in)), &missingField))
	missingField["retake"] = map[string]any{"sourceAssetId": source, "endMs": 4000}
	request("POST", base, missingField, "user", 400)
	invalid := in
	invalid.Retake = &generation.VideoRetake{SourceAssetID: missingDuration, StartMS: 0, EndMS: 4000}
	rejected := request("POST", base, invalid, "user", 400)
	if !bytes.Contains(rejected, []byte("video_retake_duration_unavailable")) {
		t.Fatal("missing duration error")
	}
	for _, r := range []generation.VideoRetake{
		{SourceAssetID: source, StartMS: -1, EndMS: 4000}, {SourceAssetID: source, StartMS: 3500, EndMS: 3000},
		{SourceAssetID: source, StartMS: 500, EndMS: 4400}, {SourceAssetID: source, StartMS: 2000, EndMS: 6000},
		{SourceAssetID: source, StartMS: 0, EndMS: 10001}, {SourceAssetID: source, StartMS: 0, EndMS: 5000},
	} {
		invalid.Retake = &r
		request("POST", base, invalid, "user", 400)
	}
	invalid = in
	invalid.InputVideoAssetIDs = []string{source} // The full source cannot stand in for a partial selection.
	request("POST", base, invalid, "user", 400)
	invalid.InputVideoAssetIDs = nil
	request("POST", base, invalid, "user", 400)
	invalid = in
	invalid.ScopeID = "personal:video-tool-test-other"
	request("POST", base, invalid, "other", 404)
	var catalog struct{ Models []models.PublicModel }
	mustProvider(t, json.Unmarshal(request("GET", "/api/v1/models", nil, "user", 200), &catalog))
	for _, m := range catalog.Models {
		if m.Name == "Seedance 2.5" {
			invalid = in
			invalid.ModelID = m.ID
			invalid.TemplateRevision = m.Revision
			invalid.Parameters = map[string]any{}
			for _, f := range m.Fields {
				invalid.Parameters[f.Key] = f.Default
			}
			request("POST", base, invalid, "user", 400)
		}
	}
	var task, replayed generation.Task
	mustProvider(t, json.Unmarshal(request("POST", base, in, "user", 201), &task))
	mustProvider(t, json.Unmarshal(request("POST", base, in, "user", 201), &replayed))
	if replayed.ID != task.ID || task.Retake == nil || *task.Retake != *in.Retake {
		t.Fatal("retake receipt mismatch")
	}
	invalid = in
	invalid.Retake = &generation.VideoRetake{SourceAssetID: source, StartMS: 1000, EndMS: 5000}
	request("POST", base, invalid, "user", 409)
	var submissions int
	original := media.Upstream.HTTP.Transport
	defer func() { media.Upstream.HTTP.Transport = original }()
	media.Upstream.HTTP.Transport = imageTransport(func(req *http.Request) (*http.Response, error) {
		return retakeFixtureResponse(t, req, bytes4s, &submissions)
	})
	worker := generation.Worker{Service: media}
	for range 4 {
		_ = worker.Work(t.Context(), &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	query := "?scopeId=" + scopeID
	var reuse generation.VideoToolReuse
	mustProvider(t, json.Unmarshal(request("GET", base+"/"+task.ID+"/input"+query, nil, "user", 200), &reuse))
	if submissions != 1 || reuse.Task.Status != "succeeded" || reuse.Task.Result == nil ||
		reuse.Task.Result.DurationMS != 4000 ||
		reuse.RetakeSource == nil || reuse.RetakeSource.ID != source || reuse.RetakeSource.DurationMS != 5000 ||
		len(reuse.VideoReferences) != 1 || reuse.VideoReferences[0].ID != retakeClipID ||
		reuse.Task.Retake == nil || *reuse.Task.Retake != *in.Retake {
		t.Fatalf("invalid archived retake or references: submits=%d task=%s", submissions, reuse.Task.Status)
	}
	request("GET", base+"/"+task.ID+"/input"+query, nil, "other", 404)
	if raw := request("GET", reuse.Task.Result.URL, nil, "user", 200); !bytes.Equal(raw, bytes4s) {
		t.Fatal("wrong archived result")
	}
	history := request("GET", base+query+"&search=selected", nil, "user", 200)
	if !bytes.Contains(history, []byte(source)) {
		t.Fatal("history lost retake selection")
	}
}

func publishRetake(t *testing.T, request videoPricingRequest) models.PublicModel {
	t.Helper()
	var conn models.Connection
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/admin/connections", models.ConnectionInput{
		Name: "Retake editing test", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
		APIKey: "retake-test-key", Enabled: imagePtr(true),
	}, "admin", 200), &conn))
	var pub models.Published
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/admin/models", models.ModelInput{
		ConnectionID: conn.ID, TemplateID: "apimart:wan2.7-videoedit", Enabled: imagePtr(true),
	}, "admin", 200), &pub))
	m := videoPriceItem(t, request, pub.ID).Model
	request("PUT", "/api/v1/admin/credits/prices/"+m.ID, credits.PriceInput{
		TemplateRevision: m.Revision, Rules: []credits.Rule{{Unit: "request", Rate: "2000"}},
	}, "admin", 200)
	listed := listVideoPrice(t, request, m.ID)
	if !listed.SupportsVideoRetake {
		t.Fatal("missing retake capability")
	}
	return listed
}

func retakeFixtureResponse(t *testing.T, req *http.Request, clip []byte, submissions *int) (*http.Response, error) {
	t.Helper()
	reply := func(body string) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	}
	if req.URL.Host == "cdn.example.com" && req.URL.Path == "/retake.mp4" {
		if req.Header.Get("Authorization") != "" {
			t.Fatal("credential on media download")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(clip))}, nil
	}
	if req.URL.Host != "api.apimart.ai" || req.Header.Get("Authorization") != "Bearer retake-test-key" {
		t.Fatal("wrong editor destination or credential")
	}
	switch req.URL.Path {
	case "/v1/videos/generations":
		*submissions++
		var body struct {
			Model     string
			VideoURLs []string `json:"video_urls"`
			Duration  *int
		}
		mustProvider(t, json.NewDecoder(req.Body).Decode(&body))
		if body.Model != "wan2.7-videoedit" || len(body.VideoURLs) != 1 || body.Duration == nil || *body.Duration != 0 {
			t.Fatal("wrong video editor payload")
		}
		signed, err := url.Parse(body.VideoURLs[0])
		mustProvider(t, err)
		if signed.Host != "input.example.com" || !strings.HasSuffix(signed.Path, "/"+retakeClipID) ||
			signed.Query().Get("token") == "" {
			t.Fatal("expected the scoped pre-cut input URL")
		}
		return reply(`{"code":200,"data":[{"task_id":"retake_fixture"}]}`)
	case "/v1/tasks/retake_fixture":
		return reply(`{"code":200,"data":{"id":"retake_fixture","status":"completed",` +
			`"result":{"videos":[{"url":["https://cdn.example.com/retake.mp4"]}]}}}`)
	}
	return &http.Response{StatusCode: 404, Body: io.NopCloser(strings.NewReader("{}"))}, nil
}
