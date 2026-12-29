package httpapitest

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
)

func exerciseAgentSessionTitle(t *testing.T, ctx context.Context, service *agent.Service,
	router http.Handler, request func(string, string, any, string, bool, int) *httptest.ResponseRecorder,
	token, other, modelID string,
) {
	t.Helper()
	const title = "咖啡品牌小红书短视频"
	const prompt = "想给自己的咖啡店做三条小红书短视频，重点讲手冲和风味"
	var calls atomic.Int32
	releaseTitle := make(chan struct{})
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Model    string
			Stream   bool
			Tokens   int   `json:"max_tokens"`
			Thinking *bool `json:"enable_thinking"`
			Messages []struct{ Role, Content string }
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		if body.Model == "qwen-flash" {
			calls.Add(1)
			if body.Stream || body.Tokens != 64 || body.Thinking == nil || *body.Thinking ||
				len(body.Messages) != 2 || body.Messages[0].Role != "system" || body.Messages[1].Role != "user" {
				return nil, errors.New("unexpected title request")
			}
			if body.Messages[1].Content != prompt {
				return &http.Response{StatusCode: 503, Body: http.NoBody}, nil
			}
			select {
			case <-req.Context().Done():
				return nil, req.Context().Err()
			case <-releaseTitle:
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(
				fmt.Sprintf(
					`{"usage":{"prompt_tokens":9,"completion_tokens":4},`+
						`"choices":[{"finish_reason":"stop","message":{"content":%q}}]}`,
					title,
				),
			))}, nil
		}
		response := `data: {"choices":[{"index":0,"delta":{"content":"可以拍三条。"},"finish_reason":null}]}` + "\n\n" +
			`data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],` +
			`"usage":{"prompt_tokens":23,"completion_tokens":12,"total_tokens":35}}` + "\n\n" +
			"data: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": {"text/event-stream"}},
			Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	firstInput := agent.Input{RequestID: "1714b64a-944f-4c71-b722-7a1635f01901", ModelID: modelID,
		ModelRevision: "chat-v1:1", Text: "[image 1] " + prompt}
	post := func(in agent.Input) agent.Run {
		t.Helper()
		var run agent.Run
		w := request("POST", "/api/v1/agent/runs", in, token, true, 202)
		if err := json.Unmarshal(w.Body.Bytes(), &run); err != nil || run.ID == "" {
			t.Fatalf("invalid accepted run: %v", err)
		}
		return run
	}
	readSession := func(run agent.Run) agent.Session {
		t.Helper()
		w := request("GET", "/api/v1/agent/sessions/"+run.SessionID, nil, token, false, 200)
		var data struct{ Session agent.Session }
		if err := json.Unmarshal(w.Body.Bytes(), &data); err != nil {
			t.Fatal(err)
		}
		return data.Session
	}
	waitFor := func(check func() bool, failure string) {
		t.Helper()
		for deadline := time.Now().Add(12 * time.Second); time.Now().Before(deadline); {
			if check() {
				return
			}
			time.Sleep(25 * time.Millisecond)
		}
		t.Fatal(failure)
	}
	first := post(firstInput)
	if repeated := post(firstInput); repeated.ID != first.ID || readSession(first).Title != firstInput.Text {
		t.Fatal("expected the original provisional title and one accepted run")
	}
	request("GET", "/api/v1/agent/sessions/"+first.SessionID+"/stream", nil, other, false, 404)
	if err := service.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer func() {
		stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := service.Queue.Stop(stopCtx); err != nil {
			t.Error(err)
		}
	}()
	finished := func(run agent.Run) bool {
		var row agent.Run
		return service.DB.ORM.WithContext(ctx).First(&row, "id = ?", run.ID).Error == nil && row.Status == "succeeded"
	}
	waitFor(func() bool { return calls.Load() == 1 && finished(first) }, "main reply waited on the title")
	if readSession(first).Title != firstInput.Text {
		t.Fatal("title changed before upstream responded")
	}
	server := httptest.NewServer(router)
	defer server.Close()
	streamCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(streamCtx, http.MethodGet,
		server.URL+"/api/v1/agent/sessions/"+first.SessionID+"/stream", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
	stream, err := server.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Body.Close()
	if stream.StatusCode != 200 {
		t.Fatalf("session stream status %d", stream.StatusCode)
	}
	close(releaseTitle)
	scanner := bufio.NewScanner(stream.Body)
	for scanner.Scan() && !strings.Contains(scanner.Text(), `"type":"session_title_updated"`) {
	}
	if !strings.Contains(scanner.Text(), `"type":"session_title_updated"`) {
		t.Fatalf("title event missing: %v", scanner.Err())
	}
	cancel()
	if readSession(first).Title != title ||
		!strings.Contains(request("GET", "/api/v1/agent/sessions", nil, token, false, 200).Body.String(), title) {
		t.Fatal("session detail and sidebar list do not expose the saved title")
	}
	next := firstInput
	next.RequestID, next.Text, next.SessionID, next.ExpectedRevision =
		"1714b64a-944f-4c71-b722-7a1635f01902", "继续", first.SessionID, 1
	continued := post(next)
	waitFor(func() bool { return finished(continued) }, "continuation did not finish")
	var observed int64
	if err := service.DB.ORM.WithContext(ctx).
		Table("agent_title_usage").
		Where("run_id=? AND outcome='received' AND input_tokens=9 AND output_tokens=4", first.ID).
		Count(&observed).Error; err != nil ||
		observed != 1 {
		t.Fatal("missing platform title receipt", observed, err)
	}
	var titleJobs int64
	err = service.DB.ORM.WithContext(ctx).Table("river_job").
		Where("queue = ? AND args->>'runId' IN ?", agent.SessionTitleQueue, []string{first.ID, continued.ID}).
		Count(&titleJobs).Error
	if err != nil || titleJobs != 1 || calls.Load() != 1 || readSession(first).Title != title {
		t.Fatal("continuation or replay generated a second title")
	}
	failedInput := firstInput
	failedInput.RequestID, failedInput.Text = "1714b64a-944f-4c71-b722-7a1635f01903", "保留原始文字"
	fallback := post(failedInput)
	waitFor(func() bool {
		var count int64
		err := service.DB.ORM.WithContext(ctx).Table("river_job").
			Where("queue = ? AND args->>'runId' = ? AND state = 'completed'", agent.SessionTitleQueue, fallback.ID).
			Count(&count).Error
		return err == nil && count == 1 && finished(fallback)
	}, "title provider failure blocked the run")
	if calls.Load() != 2 || readSession(fallback).Title != failedInput.Text {
		t.Fatal("title provider failure did not preserve the provisional title")
	}
	db := service.DB.ORM.WithContext(ctx)
	if err := db.Exec(`CREATE FUNCTION reject_title_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NEW.queue = 'agent-titles' THEN RAISE EXCEPTION 'title queue fixture'; END IF;
			RETURN NEW;
		END $$`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`CREATE TRIGGER reject_title_fixture BEFORE INSERT ON river_job
		FOR EACH ROW EXECUTE FUNCTION reject_title_fixture()`).Error; err != nil {
		t.Fatal(err)
	}
	defer db.Exec("DROP FUNCTION reject_title_fixture() CASCADE")
	failedInput.RequestID = "1714b64a-944f-4c71-b722-7a1635f01904"
	withoutJob := post(failedInput)
	waitFor(func() bool { return finished(withoutJob) }, "a title queue error rolled back the main run")
	if calls.Load() != 2 || readSession(withoutJob).Title != failedInput.Text {
		t.Fatal("a title queue error did not preserve the provisional title")
	}
}
