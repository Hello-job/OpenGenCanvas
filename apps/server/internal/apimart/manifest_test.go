package apimart

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"opengencanvas.local/server/internal/models"
	"testing"
)

func TestManifestMultipartInputs(t *testing.T) {
	ctx := context.Background()
	conn := models.RuntimeConnection{BaseURL: "https://example.test", APIKey: "fixture"}
	manifest := models.Manifest{
		Version: 1, SubmitPath: "/jobs", SubmitEncoding: "multipart",
		ModelField: "model", PromptField: "prompt", ImagesField: "image", VideosField: "video",
		MinVideos: 1, MaxVideos: 1, ResultPath: "result", VideoUpload: &models.ManifestUpload{
			Path: "/video", Field: "file", Encoding: "binary", ResultKind: "id", ResultPath: "id",
		},
		Poll: &models.ManifestPoll{Path: "/jobs/status", IDQuery: "job_id", IDPath: "id", StatusPath: "status",
			States: map[string]string{"ok": "completed", "error": "failed"}},
	}
	c := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/video":
			b, err := io.ReadAll(r.Body)
			if err != nil || string(b) != "movie" || r.Header.Get("Content-Type") != "video/mp4" {
				t.Fatalf("bad binary upload: %q %v", b, err)
			}
			return response(200, `{"id":312}`), nil
		case "/jobs":
			f, h, err := r.FormFile("image")
			if err != nil {
				t.Fatal(err)
			}
			b, err := io.ReadAll(f)
			_ = f.Close()
			if err != nil || string(b) != "pixels" || h.Header.Get("Content-Type") != "image/png" ||
				r.FormValue("video") != "312" || r.FormValue("quality") != "4K" {
				t.Fatalf("wrong multipart input: %v %q", r.Form, b)
			}
			return response(200, `{"id":"job-42"}`), nil
		case "/jobs/status":
			if r.URL.Query().Get("job_id") != "job-42" {
				t.Fatal(r.URL.Query())
			}
			return response(200, `{"status":"ok","result":"https://cdn.example/output.mp4"}`), nil
		default:
			t.Fatal("unexpected address", r.URL)
			return nil, nil
		}
	})}}
	video, err := c.UploadManifestVideo(ctx, conn, []byte("movie"), "video/mp4", manifest)
	if err != nil {
		t.Fatal(err)
	}
	image := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("pixels"))
	p := models.MediaProtocol{Manifest: &manifest, ImageField: "image_url", MaxImages: 1,
		Parameters: map[string]string{"quality": "quality"}}
	id, _, err := c.SubmitManifest(ctx, conn, "fixture", "draw", map[string]any{"quality": "4K"},
		[]string{image}, []string{video}, "", p, true)
	if err != nil || id != "job-42" {
		t.Fatal(id, err)
	}
	result, err := c.PollManifest(ctx, conn, manifest, id, true)
	if err != nil || result.Status != "completed" {
		t.Fatal(result, err)
	}
}

func TestManifestTransport(t *testing.T) {
	ctx := context.Background()
	conn := models.RuntimeConnection{BaseURL: "https://provider.example/v1", APIKey: "fixture"}
	m := models.Manifest{Version: 1, SubmitPath: "/draw",
		ModelField: "engine", PromptField: "text", ImagesField: "refs",
		Upload: &models.ManifestUpload{Path: "/assets", Field: "photo", ResultPath: "data.src"},
		Poll: &models.ManifestPoll{Path: "/jobs/{id}", IDPath: "job.key", StatusPath: "job.state",
			States: map[string]string{"done": "completed", "waiting": "processing", "error": "failed"}},
		ResultPath: "items.0.src", UsagePath: "tokens"}
	p := models.MediaProtocol{Manifest: &m, MaxImages: 1,
		ImageField: "image_urls", Parameters: map[string]string{"quality": "size"}}
	const done = `{"job":{"state":"done"},"items":[{"src":"https://cdn.example/result.png"}],` +
		`"tokens":{"input_tokens":12}}`
	calls := 0
	c := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.Header.Get("Authorization") != "Bearer fixture" {
			t.Fatal("missing auth")
		}
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/assets":
			f, _, err := r.FormFile("photo")
			if err != nil {
				t.Fatal(err)
			}
			f.Close()
			return response(200, `{"data":{"src":"https://cdn.example/ref.png"}}`), nil
		case "POST /v1/draw":
			var body map[string]any
			if json.NewDecoder(r.Body).Decode(&body) != nil || body["engine"] != "actual-4k" || body["size"] != "4K" ||
				body["text"] != "draw" || readString(body, "refs.0") != "https://cdn.example/ref.png" {
				t.Fatal("request mapping")
			}
			if m.Poll == nil {
				return response(200, done), nil
			}
			return response(200, `{"job":{"key":"a-1"}}`), nil
		case "GET /v1/jobs/a-1":
			return response(200, done), nil
		default:
			t.Fatal("unexpected call")
			return nil, nil
		}
	})}}
	ref, err := c.UploadProtocolImage(ctx, conn, []byte("pixels"), "image/png", &m)
	if err != nil {
		t.Fatal(err)
	}
	submit := func() (string, *Task, error) {
		return c.SubmitManifest(ctx, conn, "actual-4k", "draw",
			map[string]any{"quality": "4K"}, []string{ref}, nil, "", p, false)
	}
	id, syncResult, err := submit()
	if err != nil || syncResult != nil || id != "a-1" {
		t.Fatal(err, id)
	}
	result, err := c.PollManifest(ctx, conn, m, id, false)
	if err != nil || result.Status != "completed" || result.ImageURL != "https://cdn.example/result.png" ||
		string(result.Usage) != `{"input_tokens":12}` {
		t.Fatal(err, result)
	}
	m.Poll = nil
	_, syncResult, err = submit()
	if err != nil || syncResult == nil || len(syncResult.Outputs) != 1 {
		t.Fatal(err)
	}
	m.ResultPath = "missing"
	_, _, err = submit()
	var upstream *Error
	if !errors.As(err, &upstream) || !upstream.Uncertain {
		t.Fatal("unknown submission must not retry")
	}
	for _, path := range []string{"//other.example/x", "/../other",
		"/a%2Fb", "/jobs?key=value", "https://other.example"} {
		m.SubmitPath = path
		if _, _, err = submit(); err == nil {
			t.Fatal(path)
		}
	}
	if calls != 5 {
		t.Fatal(calls)
	}
}

func TestManifestMetadataAndUploadModes(t *testing.T) {
	m := models.Manifest{Version: 1, SubmitPath: "/draw", ModelField: "engine", PromptField: "prompt",
		ImagesField: "refs", ResultPath: "url", ProgressPath: "percent", ErrorPath: "error",
		Errors: map[string]string{"42": "upstream_invalid_input"},
		Bill:   &models.ManifestBill{AmountPath: "cost", Currency: "CNY"},
		Poll: &models.ManifestPoll{Path: "/jobs/{id}", IDPath: "id", StatusPath: "status",
			States: map[string]string{"1": "processing", "2": "completed", "3": "failed"}}}
	var r manifestReply
	data := []byte(`{"status":3,"percent":68,"error":42,"cost":0.1234567890123456}`)
	if !m.Valid() || json.Unmarshal(data, &r) != nil {
		t.Fatal("manifest")
	}
	task, err := mappedResult(m, r.value, false)
	if err != nil || task.ErrorCode != "upstream_invalid_input" || task.Progress != 68 || task.Bill == nil ||
		task.Bill.Amount != "0.1234567890123456" || task.Bill.Currency != "CNY" {
		t.Fatal(task, err)
	}
	m.Errors["42"] = "arbitrary text"
	if m.Valid() {
		t.Fatal("unbounded error")
	}
	delete(m.Errors, "42")
	m.ErrorPath = ""
	conn := models.RuntimeConnection{BaseURL: "https://provider.example/v1"}
	for _, mode := range []string{"binary", "json-base64", "json-data-url"} {
		m.Upload = &models.ManifestUpload{Path: "/assets", Field: "img", ResultPath: "url", Encoding: mode}
		c := &Client{HTTP: &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
			body, _ := io.ReadAll(req.Body)
			want := map[string]string{"binary": "abc", "json-base64": `{"img":"YWJj"}`,
				"json-data-url": `{"img":"data:image/png;base64,YWJj"}`}
			if string(body) != want[mode] {
				t.Fatal(mode, string(body))
			}
			return response(200, `{"url":"https://cdn.example/x.png"}`), nil
		})}}
		if _, err := c.UploadProtocolImage(context.Background(), conn, []byte("abc"), "image/png", &m); err != nil {
			t.Fatal(err)
		}
	}
}

func TestManifestPutSubmissionUsesFrozenModel(t *testing.T) {
	client := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Method != http.MethodPut || r.URL.Path != "/v1/models/video-2/generations" ||
			r.URL.Query().Get("api-version") != "2026-01" {
			t.Fatalf("wrong submission route: %s %s", r.Method, r.URL)
		}
		return nil, errors.New("supplier disconnect after receiving the request")
	})}}
	manifest := models.Manifest{ModelField: "model", SubmitMethod: "PUT", SubmitPath: "/models/{model}/generations",
		SubmitQuery: map[string]string{"api-version": "2026-01"}}
	conn := models.RuntimeConnection{BaseURL: "https://provider.example/v1"}
	err := client.requestManifest(context.Background(), conn, manifest,
		map[string]any{"model": "video-2"}, new(manifestReply))
	var provider *Error
	if !errors.As(err, &provider) || !provider.Uncertain {
		t.Fatalf("PUT result should stay uncertain, got %v", err)
	}
	if _, _, ok := manifest.SubmissionEndpoint("../elsewhere", nil); ok {
		t.Fatal("accepted a model outside the templated path")
	}
	manifest.SubmitQuery["api_key"] = "not-allowed"
	if _, _, ok := manifest.SubmissionEndpoint("video-2", nil); ok {
		t.Fatal("accepted query credentials")
	}
}
