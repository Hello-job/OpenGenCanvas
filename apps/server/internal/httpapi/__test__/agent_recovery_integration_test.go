package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
)

type agentRecoveryRequest func(string, string, any, string, bool, int) *httptest.ResponseRecorder

func recoverySSE(delta map[string]any, finish string) *http.Response {
	chunk := mustJSON(map[string]any{"choices": []any{
		map[string]any{"index": 0, "delta": delta, "finish_reason": finish},
	}})
	return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}},
		Body: io.NopCloser(strings.NewReader("data: " + chunk + "\n\ndata: [DONE]\n\n"))}
}

func recoveryCall(name, callID string, arguments any) map[string]any {
	return map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": callID,
		"type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(arguments)}}}}
}

func exerciseAgentRecovery(t *testing.T, ctx context.Context, s *agent.Service, modelID, token, other string,
	request agentRecoveryRequest,
) {
	t.Helper()
	client := s.Client
	defer func() { s.Client = client }()
	input := agent.Input{RequestID: "7ae00000-0000-4000-8000-000000000001", ModelID: modelID,
		ModelRevision: "chat-v1:1", Text: "写两幕剧本，第一幕已经保存后继续第二幕"}
	var first agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(), &first)
	posts := 0
	s.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		posts++
		if posts == 1 {
			delta := recoveryCall("save_creative_draft", "saved_scene", map[string]string{
				"title": "第一幕", "content": "已保存的第一幕，保留本稿。",
			})
			delta["reasoning_content"] = "private-recovery-sentinel"
			return recoverySSE(delta, "tool_calls"), nil
		}
		return &http.Response{StatusCode: 429, Header: http.Header{},
			Body: io.NopCloser(strings.NewReader(`{"error":"rate limited"}`))}, nil
	})}
	if err := s.Execute(ctx, first.ID); err != nil {
		t.Fatal(err)
	}
	var failed agent.Detail
	json.Unmarshal(request("GET", "/api/v1/agent/runs/"+first.ID, nil, token, false, 200).Body.Bytes(), &failed)
	if failed.Run.Status != "failed" || failed.Run.RecoveryAction != "new_run" || posts != 2 {
		t.Fatal("expected a known failure after saved work", failed.Run.Status, failed.Run.ErrorCode, posts)
	}
	t.Log("Recovery UI session:", first.SessionID)
	var artifact agent.Artifact
	if err := s.DB.ORM.Where("run_id = ?", first.ID).First(&artifact).Error; err != nil {
		t.Fatal(err)
	}
	input.RequestID = "7ae00000-0000-4000-8000-000000000002"
	input.SessionID, input.ExpectedRevision = first.SessionID, 1
	input.Text = "请继续第 1 轮未完成的工作，保留已完成的操作。"
	request("POST", "/api/v1/agent/runs", input, other, true, 404)
	var next agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(), &next)
	posts = 0
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts++
		data, _ := io.ReadAll(req.Body)
		if !bytes.Contains(data, []byte(artifact.ID)) || !bytes.Contains(data, []byte("写两幕剧本")) ||
			bytes.Contains(data, []byte("private-recovery-sentinel")) {
			t.Error("continuation lost its goal/receipts or exposed private reasoning")
		}
		if posts == 1 {
			return recoverySSE(recoveryCall("get_session_artifact", "reuse_scene",
				map[string]string{"artifactId": artifact.ID}), "tool_calls"), nil
		}
		if !bytes.Contains(data, []byte("已保存的第一幕")) {
			t.Error("saved work was not reused")
		}
		return recoverySSE(map[string]any{"content": "已保留第一幕，第二幕已续写。"}, "stop"), nil
	})}
	if err := s.Execute(ctx, next.ID); err != nil {
		t.Fatal(err)
	}
	var completed agent.Detail
	json.Unmarshal(request("GET", "/api/v1/agent/runs/"+next.ID, nil, token, false, 200).Body.Bytes(), &completed)
	if completed.Run.Status != "succeeded" || posts != 2 {
		t.Fatal("continuation did not finish", completed.Run.ErrorCode, posts)
	}
	var count int64
	s.DB.ORM.Model(&agent.Artifact{}).Where("session_id = ?", first.SessionID).Count(&count)
	if count != 1 {
		t.Fatal("saved draft repeated", count)
	}
	request("POST", "/api/v1/agent/runs", input, token, true, 202)
	if err := s.Execute(ctx, next.ID); err != nil || posts != 2 {
		t.Fatal("recovery replay executed twice", err, posts)
	}
}

func exerciseAgentMemoryCompletion(t *testing.T, ctx context.Context, s *agent.Service,
	modelID, connectionID, token, other string, request agentRecoveryRequest,
) {
	t.Helper()
	client, media, memoryURL := s.Client, s.Media, s.MemoryDatabaseURL
	setting, err := s.MemorySetting(ctx)
	if err != nil {
		t.Fatal(err)
	}
	original := setting
	defer func() {
		s.Client, s.Media, s.MemoryDatabaseURL = client, media, memoryURL
		current, e := s.MemorySetting(ctx)
		if e == nil {
			original.Version = current.Version
			_, e = s.SaveMemorySetting(ctx, original)
		}
		if e != nil {
			t.Error("restore memory configuration", e)
		}
	}()
	setting.Enabled, setting.ExtractionModelID = true, modelID
	setting.EmbeddingConnectionID, setting.EmbeddingModel = connectionID, "fixture-embedding"
	setting.EmbeddingDimensions = 3
	if _, err := s.SaveMemorySetting(ctx, setting); err != nil {
		t.Fatal(err)
	}
	s.MemoryDatabaseURL = os.Getenv("TEST_DATABASE_URL")
	c := canvas.New(s.DB.ORM)
	s.Media = &generation.Service{DB: s.DB, Canvases: c}
	cid := "7ae00000-0000-4000-8000-000000000003"
	if _, err := c.Create(ctx, "agent-test-user", cid, "Memory completion"); err != nil {
		t.Fatal(err)
	}
	modelCalls, extractionCalls := 0, 0
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body map[string]json.RawMessage
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		if strings.HasSuffix(req.URL.Path, "/embeddings") {
			var texts []string
			json.Unmarshal(body["input"], &texts)
			data := make([]any, len(texts))
			for i := range texts {
				data[i] = map[string]any{"index": i, "embedding": []float64{1, 0, 0}}
			}
			return &http.Response{StatusCode: 200, Header: http.Header{},
				Body: io.NopCloser(strings.NewReader(mustJSON(map[string]any{"data": data})))}, nil
		}
		if _, ok := body["response_format"]; ok {
			extractionCalls++
			return nil, errors.New("unknown paid memory response, never replay")
		}
		modelCalls++
		return recoverySSE(map[string]any{"content": "创作任务已完成。"}, "stop"), nil
	})}
	input := agent.Input{RequestID: "7ae00000-0000-4000-8000-000000000004", ModelID: modelID,
		ModelRevision: "chat-v1:1", Text: "以后这个画布都保留摄影风格",
		MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{CanvasID: cid}}}
	var run agent.Run
	for _, legacy := range []bool{false, true} {
		if legacy {
			input.RequestID = "7ae00000-0000-4000-8000-000000000005"
		}
		decodeBillingResponse(t, request("POST", "/api/v1/agent/runs", input, token, true, 202), &run)
		if legacy {
			// Keep the legacy completion contract covered on a pre-orchestration snapshot.
			var row agent.Run
			if err := s.DB.ORM.First(&row, "id=?", run.ID).Error; err != nil {
				t.Fatal(err)
			}
			var frozen map[string]json.RawMessage
			if err := s.Models.OpenExecution(row.ID, row.EncryptedSnapshot, &frozen); err != nil {
				t.Fatal(err)
			}
			delete(frozen, "orchestrationVersion")
			sealed, err := s.Models.SealExecution(row.ID, frozen)
			if err != nil {
				t.Fatal(err)
			}
			if err = s.DB.ORM.Model(&row).Update("encrypted_snapshot", sealed).Error; err != nil {
				t.Fatal(err)
			}
		}
		if err := s.Execute(ctx, run.ID); err != nil {
			t.Fatal(err)
		}
		var detail agent.Detail
		path := "/api/v1/agent/runs/" + run.ID
		request("GET", path, nil, token, false, 404)
		path += "?canvasId=" + cid
		decodeBillingResponse(t, request("GET", path, nil, token, false, 200), &detail)
		if detail.Run.Status != "succeeded" || detail.Run.ErrorCode != "" || detail.Run.RecoveryAction != "none" {
			t.Fatal("auxiliary memory failure changed completion", detail.Run.Status)
		}
		if legacy {
			if detail.Run.MemoryWrite == nil || detail.Run.MemoryWrite.Status != "failed" {
				t.Fatal("missing legacy write failure")
			}
			t.Log("Memory completion UI session:", run.SessionID)
		} else if detail.Run.MemoryWrite != nil || extractionCalls != 0 {
			t.Fatal("implicit memory write without manage_memory")
		}
		request("GET", path, nil, other, false, 404)
		request("POST", "/api/v1/agent/runs", input, token, true, 202)
		want := 1
		if legacy {
			want = 2
		}
		if err := s.Execute(ctx, run.ID); err != nil || modelCalls != want || extractionCalls != want-1 {
			t.Fatal("completion recovery repeated a paid call", err, modelCalls, extractionCalls)
		}
	}
}
