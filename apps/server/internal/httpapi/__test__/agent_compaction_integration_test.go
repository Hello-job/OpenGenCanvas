package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/database"
)

func exerciseAgentCompaction(
	t *testing.T,
	ctx context.Context,
	db *database.DB,
	service *agent.Service,
	router http.Handler,
	request func(string, string, any, string, bool, int) *httptest.ResponseRecorder,
	startQueue func(context.Context) error,
	token, modelID string,
) {
	t.Helper()
	bulk := strings.Repeat("Earlier draft details and scene notes. ", 690)
	const summary = "Preserve the existing scene requirements."
	var compactionCalls atomic.Int32
	var resumed atomic.Bool
	release := make(chan struct{}, 1)
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		body, err := io.ReadAll(req.Body)
		if err != nil {
			return nil, err
		}
		var payload struct{ Tools []json.RawMessage }
		if err := json.Unmarshal(body, &payload); err != nil {
			return nil, err
		}
		reply := bulk
		if len(payload.Tools) == 0 {
			if compactionCalls.Add(1) == 1 {
				select {
				case <-req.Context().Done():
					return nil, req.Context().Err()
				case <-release:
				}
			}
			reply = summary
		} else if bytes.Contains(body, []byte(summary)) {
			resumed.Store(true)
			reply = "已接着完成本轮请求。"
		}
		return agentPromptFixtureResponse([]map[string]any{{"content": reply}}, "stop"), nil
	})}
	if err := startQueue(ctx); err != nil {
		t.Fatal(err)
	}

	var run agent.Run
	var observedPending bool
	for turn := 0; turn < 5 && !resumed.Load(); turn++ {
		input := agent.Input{RequestID: fmt.Sprintf("888bbb00-0000-4000-8000-%012d", turn+1),
			SessionID: run.SessionID, ExpectedRevision: int64(turn), ModelID: modelID, ModelRevision: "chat-v1:1",
			Text: fmt.Sprintf("第 %d 轮请求：%s", turn+1, strings.Repeat("Review these scene requirements. ", 550))}
		if err := json.Unmarshal(
			request("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(),
			&run,
		); err != nil {
			t.Fatal(err)
		}
		deadline := time.Now().Add(12 * time.Second)
		for {
			var detail agent.Detail
			if err := json.Unmarshal(
				request("GET", "/api/v1/agent/runs/"+run.ID, nil, token, false, 200).Body.Bytes(),
				&detail,
			); err != nil {
				t.Fatal(err)
			}
			for _, step := range detail.Steps {
				if step.Name == "context_compaction" && step.Outcome == "pending" && !observedPending {
					observedPending = true
					var count int64
					if err := db.ORM.Model(&agent.Compaction{}).
						Where("run_id = ?", run.ID).
						Count(&count).Error; err != nil ||
						count != 0 {
						t.Fatalf("pending compaction already stored a summary: %d (%v)", count, err)
					}
					release <- struct{}{}
				}
			}
			if detail.Run.Status == "succeeded" {
				break
			}
			if (detail.Run.Status != "queued" && detail.Run.Status != "running") || time.Now().After(deadline) {
				t.Fatalf(
					"compaction fixture turn %d did not complete: status=%s error=%s",
					turn+1,
					detail.Run.Status,
					detail.Run.ErrorCode,
				)
			}
			time.Sleep(30 * time.Millisecond)
		}
	}
	if !observedPending || compactionCalls.Load() == 0 || !resumed.Load() {
		t.Fatal("expected a visible pending compaction and inference using the saved summary")
	}
	var completed agent.Step
	if err := db.ORM.Where("run_id = ? AND name = 'context_compaction' AND outcome = 'success'", run.ID).
		First(&completed).Error; err != nil {
		t.Fatal("compaction completion missing:", err)
	}
	var saved int64
	if err := db.ORM.Model(&agent.Compaction{}).
		Where("run_id = ?", run.ID).
		Count(&saved).Error; err != nil ||
		saved == 0 {
		t.Fatalf("expected saved summary: %d (%v)", saved, err)
	}
	var completionEvents int64
	if err := db.ORM.Model(&agent.Event{}).
		Where("run_id = ? AND step_id = ? AND type = 'model_finished'", run.ID, completed.ID).
		Count(&completionEvents).Error; err != nil ||
		completionEvents != 1 {
		t.Fatalf("expected one completion event: %d (%v)", completionEvents, err)
	}
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		t.Logf("Agent compaction session %s, turn %d", run.SessionID, run.Turn)
		serveAgentUIFixture(t, router)
	}
}
