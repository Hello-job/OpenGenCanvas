package apimart

import (
	"encoding/json"
	"slices"
	"strings"
	"unicode/utf8"

	"opengencanvas.local/server/internal/outbound"
)

type ImageOutput struct {
	URL    string `json:"url"`
	Index  int    `json:"index"`
	Role   string `json:"role"`
	Name   string `json:"name"`
	ZIndex int    `json:"zIndex"`
	Bounds []int  `json:"bounds,omitempty"`
	Size   string `json:"size,omitempty"`
}
type wireImage struct {
	URL                json.RawMessage `json:"url"`
	Sizes              []string        `json:"sizes"`
	LayerDecomposition bool            `json:"layer_decomposition"`
	Layers             []struct {
		ZIndex      int    `json:"z_index"`
		Name        string `json:"name"`
		BoundingBox struct {
			Normalized []int `json:"normalized"`
		} `json:"bounding_box"`
	} `json:"layers"`
}

func imageOutputs(images []wireImage) ([]ImageOutput, error) {
	outputs := []ImageOutput{}
	for _, image := range images {
		var urls []string
		var single string
		if json.Unmarshal(image.URL, &single) == nil {
			urls = []string{single}
		} else if json.Unmarshal(image.URL, &urls) != nil {
			return nil, &Error{Code: "upstream_invalid_outputs"}
		}
		if len(urls) == 0 || len(outputs)+len(urls) > 17 || len(image.Sizes) > 0 && len(image.Sizes) != len(urls) || len(image.Layers) > 0 && len(image.Layers) != len(urls) || image.LayerDecomposition && len(image.Layers) != len(urls) {
			return nil, &Error{Code: "upstream_invalid_outputs"}
		}
		for i, url := range urls {
			if _, err := outbound.ValidateURL(url); err != nil {
				return nil, &Error{Code: "outbound_address_blocked"}
			}
			item := ImageOutput{URL: url, Index: len(outputs), Role: "image", ZIndex: len(outputs)}
			if len(image.Sizes) > 0 {
				item.Size = image.Sizes[i]
			}
			if image.LayerDecomposition || len(image.Layers) > 0 {
				if i == 0 {
					item.Role = "base"
				} else {
					item.Role = "foreground"
				}
				layer := image.Layers[i]
				if utf8.RuneCountInString(layer.Name) > 200 || strings.ContainsRune(layer.Name, 0) || layer.ZIndex < 0 || layer.ZIndex > 1000 {
					return nil, &Error{Code: "upstream_invalid_outputs"}
				}
				item.Name = layer.Name
				item.ZIndex = layer.ZIndex
				item.Bounds = layer.BoundingBox.Normalized
				if item.Bounds != nil && (len(item.Bounds) != 4 || item.Bounds[0] < 0 || item.Bounds[1] < 0 || item.Bounds[2] > 1000 || item.Bounds[3] > 1000 || item.Bounds[0] >= item.Bounds[2] || item.Bounds[1] >= item.Bounds[3]) {
					return nil, &Error{Code: "upstream_invalid_outputs"}
				}
			}
			outputs = append(outputs, item)
		}
	}
	if len(outputs) == 0 {
		return nil, &Error{Code: "upstream_invalid_outputs"}
	}
	return outputs, nil
}

// Nano Banana 3 returns full-canvas PNGs in stacking order. Unlike Seedream,
// it can put each layer in a separate image group without any layer metadata.
func orderedLayerOutputs(images []wireImage) ([]ImageOutput, error) {
	images = slices.Clone(images)
	for i := range images {
		images[i].LayerDecomposition = false
	}
	outputs, err := imageOutputs(images)
	if err != nil {
		return nil, err
	}
	if len(outputs) < 2 {
		return nil, &Error{Code: "upstream_invalid_outputs"}
	}
	for i := range outputs {
		outputs[i].Role = "foreground"
		outputs[i].ZIndex = i
		outputs[i].Bounds = nil
	}
	outputs[0].Role = "base"
	return outputs, nil
}
