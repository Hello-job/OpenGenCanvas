package apimart

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"opengencanvas.local/server/internal/models"
)

const viduTestID = "995640066728538112"

func TestViduAvatarRequests(t *testing.T) {
	conn := models.RuntimeConnection{Provider: "vidu", BaseURL: "https://api.vidu.cn", APIKey: "fixture"}
	image := "data:image/png;base64,aQ=="
	audio := "data:audio/mpeg;base64,YQ=="
	requests := []ViduAvatarInput{
		{Image: image, Audio: audio, Resolution: "720p", Motion: "抬头，看向镜头"},
		{Image: image, Text: "大家好", Voice: "female-shaonv", Resolution: "540p"},
	}
	for _, in := range requests {
		c := Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path != "/ent/s_avatar/offline" || r.Method != "POST" ||
				r.Header.Get("Authorization") != "Token fixture" {
				t.Fatalf("unexpected request: %s %s", r.Method, r.URL.Path)
			}
			var body map[string]any
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatal(err)
			}
			if body["watermark"] != nil || body["model"] != "vidu-s2" || body["image"] != image ||
				body["resolution"] != in.Resolution {
				t.Fatal("incorrect model parameters")
			}
			if in.Audio == "" {
				if body["audio"] != nil || body["text"] != in.Text || body["voice"] != in.Voice ||
					body["timeline"] != nil {
					t.Fatal("incorrect speech text mode")
				}
			} else {
				if body["audio"] != audio || body["voice"] != nil || body["text"] != nil {
					t.Fatal("incorrect audio mode")
				}
				var timeline struct {
					Actions []struct {
						Text      string
						TimeRange [2]int `json:"time_range"`
					}
				}
				raw, ok := body["timeline"].(string)
				if !ok || json.Unmarshal([]byte(raw), &timeline) != nil || len(timeline.Actions) != 1 ||
					timeline.Actions[0].Text != in.Motion || timeline.Actions[0].TimeRange != [2]int{0, 1} {
					t.Fatal("action timeline must be serialized once, with a real interval")
				}
			}
			return response(200, `{"task_id":995640066728538112,"state":"created"}`), nil
		})}}
		if id, err := c.SubmitViduAvatar(t.Context(), conn, in); err != nil || id != viduTestID {
			t.Fatal("submit", id, err)
		}
	}
}

func TestViduAvatarPolling(t *testing.T) {
	conn := models.RuntimeConnection{Provider: "vidu", BaseURL: "https://api.vidu.cn", APIKey: "fixture"}
	for _, test := range []struct{ json, status, code string }{
		{`"state":"queueing","progress":10`, "processing", ""},
		{`"state":"processing","progress":45.5`, "processing", ""},
		{`"state":"failed","err_code":"CreationPolicyViolation","credits":0`, "failed", "upstream_content_rejected"},
		{`"state":"success","model":"vidus2","duration":13,"credits":13,"creations":[` +
			`{"url":"https://cdn.example.com/raw.mp4","watermarked_url":"https://cdn.example.com/marked.mp4"}]`,
			"completed", ""},
		{`"state":"success","creations":[]`, "", "upstream_invalid_outputs"},
		{`"state":"success","creations":[{"url":"https://localhost/out"}]`, "", "upstream_invalid_outputs"},
		{`"state":"success","model":"another"`, "", "upstream_invalid_response"},
		{`"state":"other"`, "", "upstream_invalid_response"},
	} {
		c := Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			if r.Method != "GET" || r.URL.Path != "/ent/v2/tasks/"+viduTestID+"/creations" ||
				r.Header.Get("Authorization") != "Token fixture" {
				t.Fatal("wrong task query")
			}
			return response(200, `{"id":"`+viduTestID+`",`+test.json+"}"), nil
		})}}
		task, err := c.PollVideo(t.Context(), conn, viduTestID)
		if test.status == "" {
			if err == nil || err.Error() != test.code {
				t.Fatal("invalid upstream data accepted", test, err)
			}
			continue
		}
		if err != nil || task.Status != test.status || task.ErrorCode != test.code {
			t.Fatal("incorrect result", test, task, err)
		}
		if task.Status == "completed" && (task.ImageURL != "https://cdn.example.com/marked.mp4" ||
			task.Bill == nil || task.Bill.DurationSeconds != 13 || task.Bill.Amount != "13" ||
			task.Bill.Currency != "VIDU_CREDIT") {
			t.Fatal("wrong artifact or supplier receipt", task)
		}
	}
}

func TestViduRejectsInvalidInputsAndTracksUnknownSubmission(t *testing.T) {
	base := ViduAvatarInput{Image: "data:image/jpeg;base64,aQ==", Text: "欢迎", Resolution: "540p"}
	for _, mutate := range []func(*ViduAvatarInput){
		func(in *ViduAvatarInput) { in.Image = "https://private.example/file" },
		func(in *ViduAvatarInput) { in.Text = " " },
		func(in *ViduAvatarInput) { in.Voice = "unknown" },
		func(in *ViduAvatarInput) { in.Audio = "data:audio/wav;base64,YQ==" },
		func(in *ViduAvatarInput) { in.Resolution = "4K" },
	} {
		in := base
		mutate(&in)
		if _, err := in.request(); err == nil {
			t.Fatal("invalid input accepted")
		}
	}
	conn := models.RuntimeConnection{Provider: "vidu", BaseURL: "https://api.vidu.cn"}
	for _, test := range []struct {
		status    int
		body      string
		uncertain bool
	}{
		{200, `{"task_id":"../wrong"}`, true}, {200, `{"id": 5}`, true}, {502, "{}", true}, {422, "{}", false},
	} {
		c := Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
			return response(test.status, test.body), nil
		})}}
		_, err := c.SubmitViduAvatar(t.Context(), conn, base)
		var upstream *Error
		if !errors.As(err, &upstream) || upstream.Uncertain != test.uncertain {
			t.Fatal("unexpected submission disposition", test, err)
		}
	}
}

func TestViduConnectionUsesNonGeneratingBalance(t *testing.T) {
	c := Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/ent/v2/credits" || r.Method != "GET" || r.Header.Get("Authorization") != "Token test" {
			t.Fatal("connection test must only read authenticated balance")
		}
		return response(200, `{"remains":[]}`), nil
	})}}
	conn := models.RuntimeConnection{Provider: "vidu", BaseURL: "https://api.vidu.cn", APIKey: "test"}
	err := c.Test(t.Context(), conn)
	if err != nil {
		t.Fatal(err)
	}
}
