package generation

import (
	"testing"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func TestSourceVideoDeliveryRequiresPublicHTTPSOrigin(t *testing.T) {
	for _, raw := range []string{"http://example.com", "https://127.0.0.1", "https://localhost", "https://example.com/private", "https://example.com?token=secret", "https://example.com#x", "https://u:p@example.com"} {
		if validInputBase(raw) {
			t.Fatal("unsafe source delivery origin", raw)
		}
	}
	if !validInputBase("https://canvas.example.com") {
		t.Fatal("public source origin rejected")
	}
}

func TestLocalRelayDeliveryIsLimitedToReviewedProtocols(t *testing.T) {
	conn := models.RuntimeConnection{Provider: "apimart", BaseURL: "https://api.apimart.ai/v1"}
	local := "http://127.0.0.1:3030"
	for _, model := range []string{"seedance-2.5", "wan2.7-videoedit"} {
		if !localRelayInput(local, conn, model, nil) || localRelayInput(local, conn, model, &models.Manifest{}) ||
			localRelayInput("https://public.example.com", conn, model, nil) {
			t.Fatal(model)
		}
	}
	if localRelayInput(local, conn, "other", nil) {
		t.Fatal("unreviewed model")
	}
	conn.BaseURL = "https://relay.example.com/v1"
	if localRelayInput(local, conn, "seedance-2.5", nil) {
		t.Fatal("custom endpoint")
	}
}

func TestKlingStudioReferencesDoNotChangeOtherTasks(t *testing.T) {
	ex := storefront.Execution{}
	ex.Runtime.Provider = "apimart"
	ex.UpstreamModel = "kling-v4"
	ex.Model.VideoTaskModes = []string{"reference"}
	ex.Protocol = &models.MediaProtocol{Defaults: map[string]any{"a": 1}}
	in := Input{toolVideo: true, VideoMode: "reference", InputAssetIDs: []string{"product", "actor"}}
	var saved runtimeSnapshot
	if err := freezeToolVideoMode(in, ex, &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Protocol.Defaults["omni_reference_task_type"] != "reference" ||
		len(ex.Protocol.Defaults) != 1 || saved.Protocol.Defaults["a"] != 1 {
		t.Fatal("incorrect frozen image roles")
	}
	in.VideoMode = "extend"
	if freezeToolVideoMode(in, ex, &saved) == nil {
		t.Fatal("unreviewed mode accepted")
	}
}
