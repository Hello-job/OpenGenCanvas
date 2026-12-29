package apimart

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestModelSpecificMediaRequests(t *testing.T) {
	for _, id := range []string{"apimart:kling-3.0", "apimart:flux-kontext-pro", "apimart:seedance-2.0", "apimart:midjourney"} {
		t.Run(id, func(t *testing.T) {
			var selected models.Template
			for _, m := range models.Catalog() {
				if m.ID == id {
					selected = m
				}
			}
			values := map[string]any{}
			for _, f := range selected.Fields {
				values[f.Key] = f.Default
			}
			client := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
				if r.URL.Path != "/v1"+selected.Execution.Path {
					t.Fatal("wrong endpoint", r.URL.Path)
				}
				var body map[string]any
				if json.NewDecoder(r.Body).Decode(&body) != nil {
					t.Fatal("invalid request")
				}
				if body["model"] != selected.UpstreamModel || body["prompt"] != "draw" {
					t.Fatal("identity changed")
				}
				if id == "apimart:kling-3.0" && (body["mode"] != "std" || body["quality"] != nil || body["resolution"] != nil) {
					t.Fatal("Kling received the generic video fields", body)
				}
				if id == "apimart:flux-kontext-pro" && body["resolution"] != nil {
					t.Fatal("Kontext does not accept resolution tiers")
				}
				if id == "apimart:seedance-2.0" && (body["generate_audio"] != true || body["audio"] != nil) {
					t.Fatal("incorrect Seedance audio mapping")
				}
				return response(200, `{"code":200,"data":[{"task_id":"task_model_specific"}]}`), nil
			})}}
			if _, err := client.SubmitMedia(context.Background(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}, selected.UpstreamModel, "draw", values, nil, nil, *selected.Execution); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestReferenceUploadUsesMultipartAndValidatesURL(t *testing.T) {
	client := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/v1/uploads/images" || r.Header.Get("Authorization") != "Bearer private" {
			t.Fatal("invalid upload request")
		}
		if err := r.ParseMultipartForm(1024); err != nil {
			t.Fatal(err)
		}
		file, header, err := r.FormFile("file")
		if err != nil {
			t.Fatal(err)
		}
		defer file.Close()
		if header.Header.Get("Content-Type") != "image/png" {
			t.Fatal("lost image MIME")
		}
		return response(200, `{"url":"https://upload.apimart.ai/reference.png"}`), nil
	})}}
	if _, err := client.UploadImage(context.Background(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1", APIKey: "private"}, []byte("png"), "image/png"); err != nil {
		t.Fatal(err)
	}
}

func TestAccountCatalogDiscoveryNeverCreatesGeneration(t *testing.T) {
	client := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" || r.URL.Path != "/v1/models" || r.URL.Query().Get("expand") != "parameters" {
			t.Fatal("discovery must be read-only")
		}
		return response(200, `{"success":true,"object":"list","data":[{"id":"model-a","category":"image","parameters":{"method":"POST","endpoint":"/v1/images/generations","schema_version":"2026-07-30","input_schema":{"type":"object"}}}]}`), nil
	})}}
	rows, err := client.ListModels(context.Background(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"})
	if err != nil || len(rows) != 1 || rows[0].Parameters == nil {
		t.Fatal("metadata was not recovered", err)
	}
}
