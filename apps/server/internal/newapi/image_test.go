package newapi

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"opengencanvas.local/server/internal/outbound"
)

func TestGatewayImageResponse(t *testing.T) {
	const inline = "data:image/png;base64,abcd"
	for _, test := range []struct {
		name, message string
		valid         bool
	}{
		{"structured", `{"images":[{"image_url":{"url":"` + inline + `"}}]}`, true},
		{"parts", `{"content":[{"type":"text","text":"done"},` +
			`{"type":"image_url","image_url":{"url":"` + inline + `"}}]}`, true},
		{"markdown", `{"content":"![image](` + inline + `)"}`, true},
		{"text only", `{"content":"try again"}`, false},
		{"multiple outputs", `{"content":"![1](https://example.test/1) ![2](https://example.test/2)"}`, false},
		{"unsafe scheme", `{"content":"![image](file:///private/image)"}`, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/v1/chat/completions" ||
					r.Header.Get("Authorization") != "Bearer fixture" {
					t.Error("incorrect gateway request")
				}
				w.Header().Set("X-Oneapi-Request-Id", "original-1")
				fmt.Fprintf(w, `{"choices":[{"message":%s}]}`, test.message)
			}))
			defer server.Close()
			c, err := New(server.URL, "fixture")
			if err != nil {
				t.Fatal(err)
			}
			result, err := c.GenerateImage(context.Background(), "model", "prompt")
			if (err == nil) != test.valid || result.RequestID != "original-1" || test.valid && result.URL != inline {
				t.Fatal("unexpected image result", err)
			}
			if test.valid && result.ErrorCode != "" || !test.valid && result.ErrorCode != "upstream_invalid_response" {
				t.Fatal("unexpected diagnostic code", result.ErrorCode)
			}
		})
	}
}

func TestGatewayImageRateLimit(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Retry-After", "17")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()
	client, err := New(server.URL, "fixture")
	if err != nil {
		t.Fatal(err)
	}
	result, err := client.GenerateImage(context.Background(), "model", "prompt")
	if err == nil || result.Status != 429 || !result.Rejected || result.RetryAfter != "17" ||
		result.ErrorCode != "upstream_rate_limited" {
		t.Fatal("missing throttle context")
	}
}

func TestOpenAIImageResult(t *testing.T) {
	for _, test := range []struct {
		body, want string
	}{
		{`{"data":[{"b64_json":"YWJj"}]}`, "data:image/png;base64,YWJj"},
		{`{"output_format":"webp","data":[{"b64_json":"YWJj"}]}`, "data:image/webp;base64,YWJj"},
		{`{"data":[{"url":"https://example.test/image.png"}]}`, "https://example.test/image.png"},
		{`{"data":[{"url":"https://example.test/1"},{"url":"https://example.test/2"}]}`, ""},
		{`{"output_format":"svg","data":[{"b64_json":"YWJj"}]}`, ""},
	} {
		var im ImageResult
		got, err := im.openAIImageURL([]byte(test.body))
		if got != test.want || (err != nil) != (test.want == "") {
			t.Fatal("unexpected OpenAI Images output", got, err)
		}
	}
}

func TestOpenAIEditReferenceOrder(t *testing.T) {
	refs := []ImageReference{
		{Data: []byte("first"), ContentType: "image/jpeg"},
		{Data: []byte("second"), ContentType: "image/webp"},
		{Data: []byte("third"), ContentType: "image/png"},
		{Data: []byte("fourth"), ContentType: "image/jpeg"},
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/images/edits" || r.ParseMultipartForm(1024) != nil ||
			len(r.MultipartForm.File["image[]"]) != len(refs) {
			t.Error("missing edit references")
			w.WriteHeader(400)
			return
		}
		for i, h := range r.MultipartForm.File["image[]"] {
			f, err := h.Open()
			if err != nil {
				t.Error(err)
				return
			}
			data, err := io.ReadAll(f)
			f.Close()
			if err != nil || string(data) != string(refs[i].Data) ||
				h.Header.Get("Content-Type") != refs[i].ContentType {
				t.Errorf("incorrect reference at position %d", i)
			}
		}
		w.Header().Set("X-Oneapi-Request-Id", "edit-ordered")
		fmt.Fprint(w, `{"data":[{"b64_json":"YWJj"}]}`)
	}))
	defer server.Close()
	c, err := New(server.URL, "fixture")
	if err != nil {
		t.Fatal(err)
	}
	result, err := c.EditOpenAIImage(
		context.Background(),
		"model",
		"prompt",
		ImageOptions{Size: "auto", Quality: "medium", Background: "transparent"},
		refs,
	)
	if err != nil || result.RequestID != "edit-ordered" || result.URL != "data:image/png;base64,YWJj" {
		t.Fatal(result, err)
	}
}

type imageTransportFailure struct{ cause error }

func (f imageTransportFailure) RoundTrip(*http.Request) (*http.Response, error) { return nil, f.cause }

func TestImageBeforeSendAndUnconfirmedFailures(t *testing.T) {
	for _, tc := range []struct {
		cause    error
		rejected bool
		code     string
	}{
		{outbound.ErrDNS, true, "outbound_dns_failed"},
		{outbound.ErrBlocked, true, "outbound_address_blocked"},
		{outbound.ErrFakeIP, true, "outbound_fake_ip"},
		{io.ErrUnexpectedEOF, false, "submission_unconfirmed"},
		{context.DeadlineExceeded, false, "upstream_request_timeout"},
	} {
		client, err := New("https://example.org", "fixture")
		if err != nil {
			t.Fatal(err)
		}
		client.http.Transport = imageTransportFailure{tc.cause}
		result, err := client.GenerateImage(context.Background(), "model", "prompt")
		if err == nil || result.Rejected != tc.rejected || result.ErrorCode != tc.code {
			t.Errorf("%v: %+v, err=%v", tc.cause, result, err)
		}
	}
}
