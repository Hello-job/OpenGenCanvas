package httpapitest

import (
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/teams"
)

type exitRetry struct{ started, resume chan struct{} }

func newExitRetry() exitRetry { return exitRetry{make(chan struct{}, 1), make(chan struct{})} }

func testExitRetry(t *testing.T, router http.Handler,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string, teamID, editor string, model models.PublicModel, params map[string]any, gate exitRetry,
	scenario *atomic.Int32, wait func(string, string) generation.Task) {
	t.Helper()
	team := scope.TeamID(teamID)
	path := "/api/v1/scopes/" + team
	read := func() (int64, int64, int64, int64) {
		var w credits.Overview
		decodeBillingResponse(t, request("GET", path+"/credits", "owner", nil, 200), &w)
		var pool, member int64
		var held int64
		for _, a := range w.Accounts {
			if a.MemberID == "" {
				pool = a.Available
			}
			if a.MemberID == editor {
				member = a.Available
				held = a.Reserved
			}
		}
		return w.Version, pool, member, held
	}
	version, pool, _, _ := read()
	request("POST", "/api/v1/admin/credits/scopes/"+team+"/adjustments", "outside",
		credits.Mutation{RequestID: uid(), Version: version, Amount: "5000", Reason: "member exit"}, 200)
	version, _, _, _ = read()
	request("POST", path+"/credit-transfers", "owner", credits.Mutation{RequestID: uid(), Version: version,
		MemberID: editor, Amount: "5000", Reason: "member allocation"}, 200)
	marker := os.Getenv("TEAM_EXIT_UI_READY")
	if marker != "" {
		listener, err := net.Listen("tcp", "127.0.0.1:18243")
		if err != nil {
			t.Fatal(err)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Logf("Open /teams/%s before creating TEAM_EXIT_UI_READY", teamID)
		until := time.Now().Add(15 * time.Minute)
		for {
			if _, err := os.Stat(marker); err == nil {
				break
			}
			if time.Now().After(until) {
				t.Fatal("team browser not ready")
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
	scenario.Store(10)
	var batch generation.ImageToolBatch
	func() {
		defer close(gate.resume)
		in := generation.ImageToolInput{Count: 1, RequestID: uid(), ScopeID: team, ModelID: model.ID,
			TemplateRevision: model.Revision, Prompt: "exit after approval", Parameters: params}
		decodeBillingResponse(t, request("POST", "/api/v1/tools/image-generator/tasks", "editor", in, 201), &batch)
		select {
		case <-gate.started:
		case <-time.After(10 * time.Second):
			t.Fatal("primary route never started")
		}
		var d teams.Detail
		teamPath := "/api/v1/teams/" + teamID
		decodeBillingResponse(t, request("GET", teamPath, "owner", nil, 200), &d)
		if marker == "" {
			request("PATCH", teamPath+"/members/"+editor, "owner",
				map[string]any{"remove": true, "version": d.Team.Version}, 204)
		} else {
			t.Log("Remove editor now")
			before := d.Team.Version
			until := time.Now().Add(30 * time.Second)
			for d.Team.Version == before && time.Now().Before(until) {
				time.Sleep(100 * time.Millisecond)
				decodeBillingResponse(t, request("GET", teamPath, "owner", nil, 200), &d)
			}
		}
		if _, got, m, h := read(); got != pool || m != 0 || h != 5000 {
			t.Fatalf("removed member: %d/%d/%d", got, m, h)
		}
	}()
	task := wait(batch.Tasks[0].ID, "succeeded")
	assertCreditReceipt(t, task.Billing, "enforced", "settled", "3000")
	if _, got, m, h := read(); got != pool+2000 || m != 0 || h != 0 {
		t.Fatalf("difference must return to team pool: got %d/%d/%d, want %d/0/0", got, m, h, pool+2000)
	}
}
