package apimart

import (
	"context"
	"net/http"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestPollPreservesSafeFailureReason(t *testing.T) {
	for _, tc := range []struct {
		name, failure, want string
	}{
		{
			"review message",
			`{"code":"task_failed","message":"Your request did not pass content safety review. ` +
				`Please adjust your prompt or input files and try again."}`,
			"upstream_content_rejected",
		},
		{
			"review code", `{"code":"content_policy_violation","message":"private detail"}`,
			"upstream_content_rejected",
		},
		{"unknown", `{"code":"task_failed","message":"private detail"}`, "upstream_generation_failed"},
		{"numeric code", `{"code":500,"message":"private detail"}`, "upstream_generation_failed"},
		{"non-object", `"private detail"`, "upstream_generation_failed"},
		{"missing", `null`, "upstream_generation_failed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
				if r.Method != http.MethodGet || r.URL.Path != "/v1/tasks/task_failed_123" {
					t.Fatal("expected a read-only task lookup")
				}
				return response(200, `{"code":200,"data":{"id":"task_failed_123","status":"failed","error":`+
					tc.failure+`}}`), nil
			})}}
			task, err := client.Poll(context.Background(),
				models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}, "task_failed_123")
			if err != nil || task.Status != "failed" || task.ErrorCode != tc.want {
				t.Fatalf("failure classification: status=%s code=%s err=%v", task.Status, task.ErrorCode, err)
			}
		})
	}
}

func TestPollInputOnlyChargeIsNotInferredFromRejection(t *testing.T) {
	for _, billed := range []bool{false, true} {
		message := "Your request did not pass content safety review."
		if billed {
			message += " This task is billed for input only, with no output cost."
		}
		client := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
			return response(200, `{"code":200,"data":{"status":"failed","error":{"code":"task_failed",`+
				`"message":"`+message+`"}}}`), nil
		})}}
		task, err := client.Poll(context.Background(),
			models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}, "task_billing_123")
		if err != nil || task.InputBilled != billed {
			t.Fatal("incorrect billing observation", err)
		}
	}
}
