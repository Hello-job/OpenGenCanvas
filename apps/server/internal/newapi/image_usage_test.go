package newapi

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/metering"
)

func TestOpenAIImageReceipt(t *testing.T) {
	var result ImageResult
	_, err := result.openAIImageURL([]byte(`{"data":[{"b64_json":"YWJj"}],"usage":{
		"input_tokens":50,"output_tokens":87,"_meters":{"usage_text":"900"},
		"input_tokens_details":{"text_tokens":10,"image_tokens":40,"cached_tokens":7,
		"cached_tokens_details":{"text_tokens":3,"image_tokens":4}}}}`))
	var receipt struct {
		Meters metering.Facts `json:"_meters"`
	}
	if err != nil || json.Unmarshal(result.Usage, &receipt) != nil {
		t.Fatal("missing image receipt")
	}
	expected := metering.Facts{"usage_text": "10", "usage_image": "40", "usage_output": "87",
		"usage_cached_text": "3", "usage_cached_image": "4"}
	for _, f := range ImageMeters() {
		if receipt.Meters[f.Key] != expected[f.Key] || expected[f.Key] == "" {
			t.Fatal(f.Key, receipt.Meters)
		}
	}
	if len(receipt.Meters) != len(expected) {
		t.Fatal(receipt.Meters)
	}
	for _, body := range []string{
		`{}`,
		`{"input_tokens":1,"output_tokens":1,"input_tokens_details":{"text_tokens":2}}`,
		`{"input_tokens":2,"output_tokens":1,` +
			`"input_tokens_details":{"text_tokens":1,"image_tokens":1,"cached_tokens":1}}`,
		`{"input_tokens":2,"output_tokens":1,"input_tokens_details":{"text_tokens":2,"cached_tokens":3}}`,
	} {
		if imageUsage([]byte(body)) != nil {
			t.Fatal("priced ambiguous usage", body)
		}
	}
}
