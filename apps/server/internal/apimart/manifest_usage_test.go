package apimart

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

func TestManifestUsageExtraction(t *testing.T) {
	m := models.Manifest{UsagePath: "usage", Meters: []metering.Field{
		{Key: "usage_units", Path: "data.0.units", Unit: "credit"},
		{Key: "usage_seconds", Path: "seconds", Unit: "second"}}}
	var body manifestReply
	payload := `{"data":[{"units":8.5000000001}],"seconds":"bad","usage":{"_meters":{"usage_units":"100"}}}`
	if err := json.Unmarshal([]byte(payload), &body); err != nil {
		t.Fatal(err)
	}
	if got := string(mappedUsage(m, body.value)); got != `{"_meters":{"usage_units":"8.5000000001"}}` {
		t.Fatal(got)
	}
	m.StreamAudio = &models.ManifestStream{DataPath: "audio", EndPath: "end", EndValues: []string{"true"}}
	stream := manifestStreamReply{manifest: m}
	if err := stream.appendFrame(body.value.(map[string]any)); err != nil {
		t.Fatal(err)
	}
	if err := stream.appendFrame(map[string]any{"seconds": "5", "end": true}); err != nil {
		t.Fatal(err)
	}
	if got := string(stream.result.Usage); got != `{"_meters":{"usage_seconds":"5","usage_units":"8.5000000001"}}` {
		t.Fatal(got)
	}
}
