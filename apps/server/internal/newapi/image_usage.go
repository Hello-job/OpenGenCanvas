package newapi

import (
	"encoding/json"
	"strconv"

	"opengencanvas.local/server/internal/metering"
)

// Image input and text input have different prices, including on cache hits.
func ImageMeters() []metering.Field {
	const details = "usage.input_tokens_details."
	return []metering.Field{
		{Key: "usage_text", Path: details + "text_tokens", Unit: "tokens"},
		{Key: "usage_image", Path: details + "image_tokens", Unit: "tokens"},
		{Key: "usage_cached_text", Path: details + "cached_tokens_details.text_tokens", Unit: "tokens"},
		{Key: "usage_cached_image", Path: details + "cached_tokens_details.image_tokens", Unit: "tokens"},
		{Key: "usage_output", Path: "usage.output_tokens", Unit: "tokens"},
	}
}

type imageInputs struct {
	Text  int64 `json:"text_tokens"`
	Image int64 `json:"image_tokens"`
}

// Keep the delivered image even when the receipt needs review. Never price a
// mixed cache hit as text or accept provider-supplied internal meter names.
func imageUsage(raw json.RawMessage) json.RawMessage {
	var u struct {
		Input   *int64 `json:"input_tokens"`
		Output  int64  `json:"output_tokens"`
		Details *struct {
			imageInputs
			Hits  *int64       `json:"cached_tokens"`
			Split *imageInputs `json:"cached_tokens_details"`
		} `json:"input_tokens_details"`
	}
	if json.Unmarshal(raw, &u) != nil || u.Input == nil || u.Details == nil || u.Output <= 0 {
		return nil
	}
	d := u.Details
	if d.Text < 0 || d.Image < 0 || d.Text > *u.Input || d.Image != *u.Input-d.Text {
		return nil
	}
	var cache imageInputs
	if d.Split != nil {
		cache = *d.Split
	} else if d.Hits != nil && *d.Hits != 0 {
		switch {
		case d.Image == 0:
			cache.Text = *d.Hits
		case d.Text == 0:
			cache.Image = *d.Hits
		case *d.Hits == *u.Input:
			cache = d.imageInputs
		default:
			return nil
		}
	}
	if cache.Text < 0 || cache.Image < 0 || cache.Text > d.Text || cache.Image > d.Image ||
		(d.Hits != nil && cache.Text+cache.Image != *d.Hits) {
		return nil
	}
	meters := metering.Facts{
		"usage_text":         strconv.FormatInt(d.Text, 10),
		"usage_image":        strconv.FormatInt(d.Image, 10),
		"usage_cached_text":  strconv.FormatInt(cache.Text, 10),
		"usage_cached_image": strconv.FormatInt(cache.Image, 10),
		"usage_output":       strconv.FormatInt(u.Output, 10),
	}
	body, _ := json.Marshal(map[string]any{
		"input_tokens": *u.Input, "output_tokens": u.Output,
		"cached_tokens": cache.Text + cache.Image, "_meters": meters,
	})
	return body
}
