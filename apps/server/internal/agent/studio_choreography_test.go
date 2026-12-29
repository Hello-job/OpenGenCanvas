package agent

import (
	"opengencanvas.local/server/internal/studio"
	"testing"
)

func TestStudioActorPatch(t *testing.T) {
	base := studio.EmptyDocument()
	out, err := patchStudioDocument(base, `{"operations":[{"collection":"actorTracks","action":"upsert","id":"walk","changes":{"actorId":"base/actor","name":"Walk","faceMovement":true,"keys":[{"time":0,"position":[0,0,0],"yaw":0},{"time":5,"position":[0,0,5],"yaw":0}]}}]}`)
	if err != nil || len(out.ActorTracks) != 1 || len(base.ActorTracks) != 0 {
		t.Fatalf("patch did not prepare blocking: %v", err)
	}
}
