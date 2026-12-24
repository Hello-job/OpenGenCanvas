package apimart

import (
	"encoding/json"
	"testing"
)

func TestLayerOutputsPreserveOrderAndMetadata(t *testing.T) {
	var wire []wireImage
	if err := json.Unmarshal([]byte(`[{"url":["https://cdn.example.com/base.png","https://cdn.example.com/front.png"],"sizes":["1024x1024","128x128"],"layer_decomposition":true,"layers":[{"z_index":0},{"z_index":2,"name":"主体","bounding_box":{"normalized":[20,30,200,300]}}]}]`), &wire); err != nil {
		t.Fatal(err)
	}
	outputs, err := imageOutputs(wire)
	if err != nil || len(outputs) != 2 || outputs[0].Role != "base" || outputs[1].Role != "foreground" || outputs[1].Name != "主体" || outputs[1].ZIndex != 2 || len(outputs[1].Bounds) != 4 {
		t.Fatal("layer metadata lost", err)
	}
	wire[0].Layers = wire[0].Layers[:1]
	if _, err := imageOutputs(wire); err == nil {
		t.Fatal("mismatched output/metadata arrays accepted")
	}
}
func TestEveryOutputURLIsValidated(t *testing.T) {
	var wire []wireImage
	_ = json.Unmarshal([]byte(`[{"url":["https://cdn.example.com/first.png","http://127.0.0.1/private.png"]}]`), &wire)
	if _, err := imageOutputs(wire); err == nil {
		t.Fatal("unsafe later output was ignored")
	}
}

func TestNanoLayersPreserveStackingAcrossGroups(t *testing.T) {
	var wire []wireImage
	if err := json.Unmarshal([]byte(`[{"url":"https://cdn.example.com/base.png"},
{"layer_decomposition":true,"url":[
"https://cdn.example.com/apple.png","https://cdn.example.com/leaf.png"]}]`), &wire); err != nil {
		t.Fatal(err)
	}
	if _, err := imageOutputs(wire); err == nil {
		t.Fatal("Seedream layer metadata must remain mandatory")
	}
	got, err := orderedLayerOutputs(wire)
	if err != nil || len(got) != 3 || got[0].Role != "base" || got[1].Role != "foreground" ||
		got[2].ZIndex != 2 || got[2].Role != "foreground" || got[2].URL != "https://cdn.example.com/leaf.png" {
		t.Fatal("full canvas output order lost", got, err)
	}
	if _, err := orderedLayerOutputs(wire[:1]); err == nil {
		t.Fatal("a single flat image cannot represent a decomposition")
	}
}
