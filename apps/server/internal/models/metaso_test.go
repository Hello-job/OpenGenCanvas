package models

import (
	"testing"
)

func TestMetasoH3Contract(t *testing.T) {
	model, ok := template("metaso:MiniMax-H3")
	if !ok || !executable(model) || model.Icon != "minimax" || model.Execution.MaxImages != 4 ||
		model.Execution.MaxVideos != 0 {
		t.Fatal("missing reviewed Metaso H3 contract")
	}
	parameters := map[string]any{}
	for _, field := range model.Fields {
		parameters[field.Key] = field.Default
	}
	if parameters["fastMode"] != false || parameters["contextIr"] != false {
		t.Fatal("extra paid features must require an explicit choice")
	}
	for _, resolution := range []string{"480p", "768P", "1080p", "2K"} {
		for _, duration := range []float64{4, 15, 16, 30} {
			parameters["resolution"], parameters["duration"] = resolution, duration
			if (validateMediaCombination(model, parameters) == nil) != (resolution != "2K" || duration <= 15) {
				t.Fatal("wrong resolution/duration constraint", resolution, duration)
			}
		}
	}
	execution := MediaTarget{Runtime: RuntimeConnection{Provider: "metaso"}, Protocol: model.Execution}
	for _, dimensions := range [][2]int{{640, 360}, {256, 256}, {5760, 5760}} {
		if err := execution.ValidateImage(dimensions[0], dimensions[1], 1024); err != nil {
			t.Fatal("valid H3 reference rejected", err)
		}
	}
	for _, dimensions := range [][2]int{{255, 256}, {5761, 1024}, {256, 1024}, {1024, 256}} {
		if execution.ValidateImage(dimensions[0], dimensions[1], 1024) == nil {
			t.Fatal("invalid H3 reference accepted", dimensions)
		}
	}
	if execution.ValidateInput("prompt", 5, 0) == nil || execution.ValidateInput("prompt", 0, 1) == nil {
		t.Fatal("unsupported reference count accepted")
	}
	if endpoint, err := endpoint("metaso", ""); err != nil || endpoint != "https://metaso.cn/api/minimax/v2" {
		t.Fatal("wrong default endpoint", err)
	}
}
