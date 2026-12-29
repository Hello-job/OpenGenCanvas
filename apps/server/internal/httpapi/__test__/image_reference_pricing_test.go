package httpapitest

import (
	"encoding/json"
	"strconv"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
)

func testImageReferencePricing(
	t *testing.T, in generation.ImageToolInput, foreign string,
	request func(method, path string, body any, actor string, csrf bool, want int) []byte,
	wait func(taskID, want string) generation.Task,
) {
	t.Helper()
	const estimatePath = "/api/v1/credit-estimates"
	const tasksPath = "/api/v1/tools/image-generator/tasks"
	pricePath := "/api/v1/admin/credits/prices/" + in.ModelID
	price := credits.PriceInput{Version: 1, TemplateRevision: in.TemplateRevision, Rules: []credits.Rule{{
		Action: "generation", Unit: "request", Rate: "4000", ReferenceImageRate: "2000",
	}}}
	request("PUT", pricePath, price, "viewer", true, 403)
	request("PUT", pricePath, price, "owner", true, 200)
	request("PUT", pricePath, price, "owner", true, 409)
	preview := credits.PricePreviewInput{
		PriceSample: credits.PriceSample{Parameters: in.Parameters, TemplateRevision: in.TemplateRevision},
		Rules:       price.Rules, Action: "generation", Prompt: in.Prompt,
	}
	var count int
	estimate := credits.EstimateInput{ReferenceCount: &count, Input: credits.QuoteInput{
		ScopeID: in.ScopeID, ModelID: in.ModelID, TemplateRevision: in.TemplateRevision,
		Parameters: in.Parameters, Prompt: in.Prompt,
	}}
	for n, want := range []int64{4000, 6000, 8000} {
		count = n
		estimate.Input.InputAssetIDs = in.InputAssetIDs[:n]
		preview.ReferenceImageCount = n
		wantAmount := strconv.FormatInt(want, 10)
		var admin credits.PricePreview
		raw := request("POST", pricePath+"/preview", preview, "owner", true, 200)
		mustProvider(t, json.Unmarshal(raw, &admin))
		var public credits.Estimate
		mustProvider(t, json.Unmarshal(request("POST", estimatePath, estimate, "owner", true, 200), &public))
		var quote credits.Quote
		raw = request("POST", "/api/v1/credit-quotes", estimate.Input, "owner", true, 200)
		mustProvider(t, json.Unmarshal(raw, &quote))
		if admin.Amount == nil || *admin.Amount != wantAmount || public.Amount != wantAmount || quote.Amount != want {
			t.Fatalf("reference pricing mismatch for %d images: admin %+v, estimate %+v, quote %+v",
				n, admin, public, quote)
		}
	}
	count = 1
	request("POST", estimatePath, estimate, "owner", true, 400)
	estimate.Input.InputAssetIDs = []string{foreign}
	request("POST", estimatePath, estimate, "owner", true, 404)
	count = 2
	estimate.Input.InputAssetIDs = []string{in.InputAssetIDs[0], in.InputAssetIDs[0]}
	request("POST", estimatePath, estimate, "owner", true, 400)

	var batch generation.ImageToolBatch
	mustProvider(t, json.Unmarshal(request("POST", tasksPath, in, "owner", true, 201), &batch))
	if len(batch.Tasks) != 2 {
		t.Fatal("expected two separately priced image tasks")
	}
	for _, task := range batch.Tasks {
		finished := wait(task.ID, "succeeded")
		receipt := finished.Billing
		if receipt == nil || receipt.Amount == nil || *receipt.Amount != "8000" ||
			receipt.Consumed == nil || *receipt.Consumed != "8000" {
			t.Fatalf("task with two references did not settle at 8 credits: %+v", receipt)
		}
	}
}
