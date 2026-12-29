package httpapitest

import (
	"net"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
)

func TestCanvasNodeHistoryAgentReceipt(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	fixture := imageAcceptanceFixture{
		Requirement:     agent.ImageRequirementInput{Count: 2, Width: 1024, Height: 1024},
		MismatchedWidth: 960,
	}
	f := setupImageAcceptanceHTTP(t, dsn, fixture)
	session := exerciseImageAcceptanceCanvas(t, f, fixture)
	const canvasID = "a6e00000-0000-4000-8100-000000000010"
	const pageID = "a6e00000-0000-4000-8100-000000000011"
	path, scope := "/api/v1/canvases/"+canvasID, "?canvasId="+canvasID
	original := f.media(t, session, scope)
	first := original[0]
	nodeID := *first.CanvasNodeID
	old := first.Generation
	doc := imageHarnessJSON[canvas.Document](t, f, "GET", path, nil, 200)
	before := f.posts.Load()
	repeat := generation.Input{
		RequestID: "a6e00000-0000-4000-8120-000000000001",
		CanvasID:  canvasID, NodeID: nodeID, CanvasRevision: doc.Canvas.Revision, SessionID: pageID, LeaseGeneration: 1,
		ModelID: old.ModelID, TemplateRevision: old.TemplateRevision, Prompt: old.Prompt, Parameters: old.Parameters,
		InputAssetIDs: old.InputAssetIDs,
	}
	task := imageHarnessJSON[generation.Task](t, f, "POST", "/api/v1/image-tasks", repeat, 201)
	for deadline := time.Now().Add(25 * time.Second); time.Now().Before(deadline); time.Sleep(80 * time.Millisecond) {
		task = imageHarnessJSON[generation.Task](t, f, "GET", "/api/v1/image-tasks/"+task.ID, nil, 200)
		if task.Status == "succeeded" {
			break
		}
		if task.Status == "failed" || task.Status == "uncertain" {
			t.Fatal(task.Status, task.ErrorCode)
		}
	}
	if task.Result == nil || task.Result.ID == old.Result.ID {
		t.Fatalf("repeat generation did not archive a distinct result: %v", task.Status)
	}
	var data canvas.Data
	for _, node := range doc.Nodes {
		if node.ID == nodeID {
			data = node.Data
		}
	}
	data.AssetID = task.Result.ID
	batch := canvas.EmptyBatch("a6e00000-0000-4000-8120-000000000002", doc.Canvas.Revision)
	batch.Access = canvas.Access{SessionID: pageID, Generation: 1}
	batch.Nodes.Update = []canvas.NodeUpdate{
		{ID: nodeID, Changes: canvas.NodeChanges{ExpectedTaskID: &task.ID, Data: &data}},
	}
	result := imageHarnessJSON[canvas.BatchResult](t, f, "POST", path+"/batch", batch, 200)
	historyPath := path + "/nodes/" + nodeID + "/generation-history"
	history := imageHarnessJSON[generation.NodeGenerationHistory](t, f, "GET", historyPath, nil, 200)
	if history.TotalBatches != 2 || history.TotalAssets != 2 || history.CurrentAssetID != task.Result.ID ||
		history.Batches[1].TaskID != old.ID || history.Batches[1].Assets[0].ID != old.Result.ID {
		t.Fatalf("node history does not contain both results: %+v", history)
	}
	f.request(t, "GET", historyPath, nil, f.other, 404)
	if row := f.media(t, session, scope)[0]; row.CanvasResultState != "saved" {
		t.Fatalf("terminal Agent result lost the original canvas save receipt: %s", row.CanvasResultState)
	}
	if os.Getenv("CANVAS_HISTORY_AGENT_BROWSER") == "1" {
		verifyCanvasHistoryAgentBrowser(t, f, canvasID, session, old.Result.ID)
	}

	// A different node in the same canvas cannot donate a history entry.
	batch.BaseRevision = result.Canvas.Revision
	batch.RequestID = "a6e00000-0000-4000-8120-000000000003"
	other := original[1].Generation
	data.AssetID = other.Result.ID
	data.OutputSelection = &canvas.OutputSelection{TaskID: other.ID, AssetID: data.AssetID, BaseTaskID: task.ID}
	f.request(t, "POST", path+"/batch", batch, f.token, 400)
	data.AssetID = old.Result.ID
	data.OutputSelection = &canvas.OutputSelection{TaskID: old.ID, AssetID: data.AssetID, BaseTaskID: old.ID}
	f.request(t, "POST", path+"/batch", batch, f.token, 409)
	data.OutputSelection.BaseTaskID = task.ID
	db := f.service.DB.ORM
	imageHarnessMust(t, db.Exec(`CREATE FUNCTION reject_history_save() RETURNS trigger LANGUAGE plpgsql AS $$
	BEGIN RAISE EXCEPTION 'fixture rejects the final save receipt'; END $$;
	CREATE TRIGGER reject_history_save BEFORE INSERT ON canvas_save_requests
	FOR EACH ROW EXECUTE FUNCTION reject_history_save()`).Error)
	f.request(t, "POST", path+"/batch", batch, f.token, 500)
	imageHarnessMust(
		t,
		db.Exec("DROP TRIGGER reject_history_save ON canvas_save_requests; DROP FUNCTION reject_history_save()").Error,
	)
	history = imageHarnessJSON[generation.NodeGenerationHistory](t, f, "GET", historyPath, nil, 200)
	if history.CurrentAssetID != task.Result.ID {
		t.Fatal("rejected save left a partially selected result")
	}
	result = imageHarnessJSON[canvas.BatchResult](t, f, "POST", path+"/batch", batch, 200)
	f.request(t, "POST", path+"/batch", batch, f.token, 200)
	doc = imageHarnessJSON[canvas.Document](t, f, "GET", path, nil, 200)
	for _, node := range doc.Nodes {
		if node.ID == nodeID && (node.TaskID != task.ID || node.Data.AssetID != old.Result.ID ||
			node.Data.OutputSelection == nil || node.Data.OutputSelection.BaseTaskID != task.ID) {
			t.Fatal("reload changed the task pointer or historical selection")
		}
	}
	if doc.Canvas.Revision != result.Canvas.Revision || f.posts.Load()-before != 1 {
		t.Fatal("replaying a history selection changed the revision or dispatched a task")
	}
}

func verifyCanvasHistoryAgentBrowser(t *testing.T, f *imageAcceptanceHTTP, canvasID, session, assetID string) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:18191")
	imageHarnessMust(t, err)
	server := httptest.NewUnstartedServer(f.handler)
	imageHarnessMust(t, server.Listener.Close())
	server.Listener = listener
	server.Start()
	defer server.Close()
	cmd := exec.Command("python3", "../../../../../tests/integration/canvas-node-history-browser.py", "agent")
	cmd.Stdin = strings.NewReader(mustJSON(map[string]string{
		"base": f.origin, "cookie": sessionCookie, "token": f.token,
		"canvas": canvasID, "session": session, "asset": assetID,
	}))
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("Agent history browser: %v\n%s", err, output)
	}
	t.Log(strings.TrimSpace(string(output)))
}
