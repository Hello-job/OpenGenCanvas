package agent

import (
	"bytes"
	"encoding/json"
	"reflect"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestMediaModelChoicesUseRequestedConditions(t *testing.T) {
	model := models.PublicModel{ID: "image", Kind: "image",
		Fields: []models.Field{
			{Key: "size", Kind: "choices", Default: "1K", Options: []models.Option{{Value: "1K"}, {Value: "4K"}}},
			{
				Key:     "quality",
				Kind:    "choices",
				Default: "standard",
				Options: []models.Option{{Value: "standard"}, {Value: "high"}},
			},
		},
		Variants: []models.SelectionVariant{
			{
				Fields: map[string]models.ParameterOverride{
					"size":    {Allowed: []any{"1K"}},
					"quality": {Allowed: []any{"standard"}},
				},
			},
			{
				Fields: map[string]models.ParameterOverride{
					"size":    {Allowed: []any{"4K"}},
					"quality": {Allowed: []any{"high"}},
				},
			},
		},
	}
	value, code := mediaModelChoices(model, MediaOptions{}, mediaModelQuery{
		Field: "quality", Parameters: map[string]any{"size": "4K"},
	})
	want := map[string]any{"modelId": "image", "field": "quality", "values": []any{"high"}}
	if code != "" || !reflect.DeepEqual(value, want) {
		t.Fatalf("expected only quality choices at 4K, got %v (%s)", value, code)
	}
}

func TestModelMediaToolResultKeepsReplayIdentifiers(t *testing.T) {
	const legacyList = "legacy long specification"
	discovery := toolResult("", map[string]any{"chat": []any{}, "media": []any{
		map[string]any{"id": "model", "name": "Image model", "kind": "image", "description": legacyList},
	}})
	modelDiscovery := modelMediaToolResult("list_available_models", discovery)
	if bytes.Contains(modelDiscovery, []byte(legacyList)) || !bytes.Contains(modelDiscovery, []byte("Image model")) {
		t.Fatalf("legacy catalog leaked into model context: %s", modelDiscovery)
	}

	receipt := toolResult("", map[string]any{"complete": true, "requests": []any{map[string]any{
		"id": "request", "prompt": "stored prompt", "canvasNodeId": "node", "status": "approved",
		"generation": map[string]any{"id": "task", "status": "succeeded", "result": map[string]any{
			"id": "asset", "url": "stored download URL", "width": 1024,
		}},
	}}})
	var projected struct {
		Content []block         `json:"content"`
		Details json.RawMessage `json:"details"`
	}
	modelReceipt := modelMediaToolResult("ogc_create_media_batch", receipt)
	if err := json.Unmarshal(
		modelReceipt,
		&projected,
	); err != nil || len(projected.Content) != 1 ||
		projected.Details != nil {
		t.Fatalf("expected one model-visible receipt: %s (%v)", modelReceipt, err)
	}
	wantText := `{"complete":true,"requests":[{"canvasNodeId":"node","generation":{"id":"task",` +
		`"result":{"id":"asset","width":1024},"status":"succeeded"},"id":"request",` +
		`"status":"approved"}]}`
	if projected.Content[0].Text != wantText || !bytes.Contains(receipt, []byte("stored prompt")) {
		t.Fatalf("media receipt lost identifiers or changed persisted content: %s", modelReceipt)
	}
}
