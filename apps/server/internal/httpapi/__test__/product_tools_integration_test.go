package httpapitest

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
)

func testProductToolsIntegration(t *testing.T, db *database.DB, input generation.ImageToolInput, styleID string,
	request func(string, string, any, string, bool, int) []byte, id func() string,
	waitTask func(string, string) generation.Task,
) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const path = "/api/v1/tools/image-generator/tasks"
	configs := []generation.ProductSetSelection{
		{Tool: "detail-page", Layout: "aplus-web", Modules: []string{"hero", "core", "usageScene"}},
		{Tool: "hot-seller-replicate", Replication: "high", ReferenceAssetID: styleID},
		{Tool: "product-retouch", Optimizations: []string{"gloss", "clarity"}},
		{Tool: "product-recolor", TargetColor: "#445566", Region: "商品主体"},
	}
	for _, c := range configs {
		c.Platform, c.Language, c.Mode = "amazon", "en", "custom"
		plan, err := generation.PlanProductSet(generation.ProductSetPlanInput{ProductSet: c, Prompt: input.Prompt})
		must(err)
		input.ProductSet, input.Count, input.RequestID = &c, len(plan.Shots), id()
		refs := input.InputAssetIDs[:1]
		input.InputAssetIDs = append([]string{}, refs...)
		if c.Tool == "hot-seller-replicate" {
			input.InputAssetIDs = append(input.InputAssetIDs, styleID)
		}
		request("POST", path, input, "viewer", true, 403)
		request("POST", path, input, "outside", true, 404)
		var batch generation.ImageToolBatch
		must(json.Unmarshal(request("POST", path, input, "owner", true, 201), &batch))
		if len(batch.Tasks) != len(plan.Shots) {
			t.Fatal("incomplete module batch")
		}
		for index, task := range batch.Tasks {
			if task.ProductSet == nil || task.ProductSet.Tool != c.Tool || task.Prompt != plan.Shots[index].Prompt {
				t.Fatal("tool input not frozen")
			}
			archived := waitTask(task.ID, "succeeded")
			if archived.Result == nil {
				t.Fatal("unarchived tool result")
			}
		}
		var replay generation.ImageToolBatch
		must(json.Unmarshal(request("POST", path, input, "owner", true, 201), &replay))
		if replay.Tasks[0].ID != batch.Tasks[0].ID {
			t.Fatal("tool replay created tasks")
		}
		var restored generation.ImageToolReuse
		must(json.Unmarshal(request("GET", path+"/"+batch.Tasks[0].ID+"/input?scopeId="+input.ScopeID,
			nil, "viewer", false, 200), &restored))
		got, _ := json.Marshal(restored.Task.ProductSet.ProductSetSelection)
		want, _ := json.Marshal(c)
		if string(got) != string(want) || len(restored.References) != len(input.InputAssetIDs) {
			t.Fatal("tool reuse lost fields or reference roles")
		}
		var page generation.ImageToolPage
		must(json.Unmarshal(request("GET", path+"?scopeId="+input.ScopeID+"&productTool="+c.Tool,
			nil, "viewer", false, 200), &page))
		if len(page.Tasks) != len(batch.Tasks) {
			t.Fatal("tool history incomplete")
		}
		for _, task := range page.Tasks {
			if task.ProductSet == nil || task.ProductSet.Tool != c.Tool {
				t.Fatal("cross-tool history leak")
			}
		}
		changed := input
		changed.RequestID = id()
		changed.ScopeID = "personal:image-tool-owner"
		request("POST", path, changed, "owner", true, 400)
		if db.ORM.Model(&generation.Task{}).Where("id=?", batch.Tasks[0].ID).
			Update("product_set", `{"revision":"mutated"}`).Error == nil {
			t.Fatal("tool snapshot mutable")
		}
	}
	request("GET", path+"?scopeId="+input.ScopeID+"&productTool=unknown", nil, "owner", false, 400)
	var legacy generation.ImageToolPage
	must(json.Unmarshal(request("GET", path+"?scopeId="+input.ScopeID+"&productTool=product-set",
		nil, "viewer", false, 200), &legacy))
	if len(legacy.Tasks) != 7 {
		t.Fatal("legacy product-set history did not survive")
	}
	invalid := input
	invalid.RequestID = id()
	invalid.ProductSet = &generation.ProductSetSelection{
		Tool: "hot-seller-replicate", Platform: "amazon", Language: "en",
		Mode: "custom", Replication: "high", ReferenceAssetID: styleID}
	invalid.InputAssetIDs = []string{styleID}
	invalid.Count = 1
	request("POST", path, invalid, "owner", true, 400)
}
