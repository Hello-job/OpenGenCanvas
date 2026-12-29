package httpapitest

import (
	"testing"

	"opengencanvas.local/server/internal/agent"
)

// These fixtures exercise already-accepted v8 requests and their frozen async
// semantics. New v9 completion-tool journeys are covered separately; production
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
