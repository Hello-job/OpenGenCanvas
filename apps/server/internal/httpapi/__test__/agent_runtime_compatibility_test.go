package httpapitest

import (
	"testing"

	"opengencanvas.local/server/internal/agent"
)

// The simulated provider uses the v8 namespaces independently of the server.
const (
	v8CanvasScope   = "canvas_"
	v8GenerateScope = "generate_"
	v8ReadCanvas    = v8CanvasScope + "get_state"
	v8ArrangeCanvas = v8CanvasScope + "arrange_nodes"
	v8CreateMedia   = v8GenerateScope + "media"
)

// These fixtures exercise already-accepted v8 requests and their frozen async
// semantics. Current completion-tool journeys are covered separately; production
// has no endpoint that can alter a frozen snapshot.
func useAsynchronousMediaSnapshot(t *testing.T, s *agent.Service, run agent.Run) {
	t.Helper()
	var snapshot map[string]any
	if err := s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snapshot); err != nil {
		t.Fatal(err)
	}
	snapshot["runtimeRevision"] = "pi-1.4.0:tools-v8"
	frozen, err := s.Models.SealExecution(run.ID, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.DB.ORM.Model(&agent.Run{}).Where("id = ?", run.ID).Update("encrypted_snapshot", frozen).Error; err != nil {
		t.Fatal(err)
	}
}
