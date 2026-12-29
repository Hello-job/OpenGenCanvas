package apimart

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/iotest"

	"opengencanvas.local/server/internal/models"
)

func TestAudioResponseContracts(t *testing.T) {
	conn := models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}
	for name, body := range map[string]string{
		"empty":         `{"code":200,"data":{"id":"a","status":"completed","result":{"music":[]}}}`,
		"invalid URL":   `{"code":200,"data":{"id":"a","status":"completed","result":{"music":[{"audio_url":"file:///tmp/audio.mp3"}]}}}`,
		"invalid title": `{"code":200,"data":{"id":"a","status":"completed","result":{"music":[{"title":"bad\u0000title","audio_url":"https://audio.example.com/a"}]}}}`,
		"incomplete":    `{"code":200,"data":{"id":"a","status":"completed","result":{"music":[{"status":"failed","audio_url":"https://audio.example.com/a"}]}}}`,
	} {
		t.Run(name, func(t *testing.T) {
			client := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) { return response(200, body), nil })}}
			_, err := client.PollAudio(t.Context(), conn, "a")
			if err == nil || err.Error() != "upstream_invalid_outputs" {
				t.Fatal("invalid outputs accepted", err)
			}
		})
	}
	client := &Client{HTTP: &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.URL.Path != "/v1/music/tasks/a" {
			t.Fatal("image poll route used for audio")
		}
		return response(200, `{"code":200,"data":{"id":"a","status":"unknown","progress":0}}`), nil
	})}}
	task, err := client.PollAudio(context.Background(), conn, "a")
	if err != nil || task.Status != "unknown" || len(task.Outputs) != 0 {
		t.Fatal(task, err)
	}
}

func TestSpeechUnknownBodyNeverRetries(t *testing.T) {
	calls := 0
	client := &Client{HTTP: &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.Header.Get("Accept") != "audio/wav" || !strings.HasSuffix(req.URL.Path, "/audio/speech") {
			t.Fatal("wrong binary protocol")
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(iotest.ErrReader(io.ErrUnexpectedEOF))}, nil
	})}}
	_, _, err := client.SubmitAudio(t.Context(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}, "gpt-4o-mini-tts", "hello", map[string]any{}, models.MediaProtocol{AudioMode: "tts", Path: "/audio/speech"})
	var failure *Error
	if !errors.As(err, &failure) || !failure.Uncertain || calls != 1 {
		t.Fatal("unknown speech was not retained", err, calls)
	}
}
