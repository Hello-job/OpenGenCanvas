package httpapitest

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/storefront"
)

func testProductSetIntegration(t *testing.T, db *database.DB, input generation.ImageToolInput,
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
	const planPath = "/api/v1/tools/product-set/plan"
	config := generation.ProductSetSelection{Platform: "amazon", Language: "en", Mode: "smart", White: 1}
	planInput := generation.ProductSetPlanInput{ProductSet: config, Prompt: "真实商品资料"}
	request("POST", planPath, planInput, "", true, 401)
	request("POST", planPath, planInput, "owner", false, 403)
	var plan generation.ProductSetPlan
	must(json.Unmarshal(request("POST", planPath, planInput, "viewer", true, 200), &plan))
	if len(plan.Shots) != 7 || plan.Selection.Scene != 2 {
		t.Fatal("recommended recipe missing")
	}
	input.RequestID, input.Count, input.Prompt, input.ProductSet = id(), 7, planInput.Prompt, &config
	request("POST", path, input, "viewer", true, 403)
	request("POST", path, input, "outside", true, 404)
	invalid := input
	invalid.RequestID = id()
	invalid.InputAssetIDs = nil
	request("POST", path, invalid, "owner", true, 400)
	invalid = input
	invalid.RequestID, invalid.Count = id(), 6
	request("POST", path, invalid, "owner", true, 400)
	badConfig := config
	badConfig.Platform = "untrusted"
	invalid.ProductSet = &badConfig
	request("POST", path, invalid, "owner", true, 400)
	var batch generation.ImageToolBatch
	must(json.Unmarshal(request("POST", path, input, "owner", true, 201), &batch))
	if len(batch.Tasks) != 7 {
		t.Fatal("incomplete ecommerce batch")
	}
	seen := map[string]bool{}
	for _, task := range batch.Tasks {
		if task.ProductSet == nil || task.ProductSet.BatchID != input.RequestID || task.UserPrompt != input.Prompt ||
			seen[task.Prompt] || task.ProductSet.Total != 7 {
			t.Fatal("missing distinct frozen recipe")
		}
		seen[task.Prompt] = true
		finished := waitTask(task.ID, "succeeded")
		if finished.Result == nil || finished.ProductSet == nil {
			t.Fatal("success without archived product output")
		}
	}
	var replay generation.ImageToolBatch
	must(json.Unmarshal(request("POST", path, input, "owner", true, 201), &replay))
	if replay.Tasks[0].ID != batch.Tasks[0].ID {
		t.Fatal("replay duplicated product batch")
	}
	changed := input
	changed.Prompt = "changed product facts"
	request("POST", path, changed, "owner", true, 409)
	var restored generation.ImageToolReuse
	must(json.Unmarshal(request("GET", path+"/"+batch.Tasks[0].ID+"/input?scopeId="+input.ScopeID,
		nil, "viewer", false, 200), &restored))
	if restored.Count != 7 || restored.Task.ProductSet == nil || len(restored.References) != 1 {
		t.Fatal("reuse lost recipe")
	}
	var ordinary, products generation.ImageToolPage
	must(json.Unmarshal(request("GET", path+"?scopeId="+input.ScopeID, nil, "viewer", false, 200), &ordinary))
	must(json.Unmarshal(request("GET", path+"?scopeId="+input.ScopeID+"&productSet=true",
		nil, "viewer", false, 200), &products))
	if len(products.Tasks) != 7 {
		t.Fatal("product history incomplete")
	}
	for _, task := range ordinary.Tasks {
		if task.ProductSet != nil {
			t.Fatal("product leaked into ordinary history")
		}
	}
	request("GET", path+"?scopeId="+input.ScopeID+"&productSet=true", nil, "outside", false, 404)
	if db.ORM.Model(&generation.Task{}).Where("id=?", batch.Tasks[0].ID).
		Update("product_set", `{"revision":"tampered"}`).Error == nil {
		t.Fatal("product snapshot mutable")
	}
	if db.ORM.Model(&generation.Task{}).Where("id=?", batch.Tasks[0].ID).
		Update("user_prompt", "tampered").Error == nil {
		t.Fatal("product facts mutable")
	}
	count := func() string {
		values := []int64{}
		for _, table := range []string{"image_tasks", "river_job", "image_tool_requests",
			"credit_execution_charges", "resource_reservations"} {
			var value int64
			must(db.ORM.Table(table).Count(&value).Error)
			values = append(values, value)
		}
		return fmt.Sprint(values)
	}
	before := count()
	rollback := input
	rollback.RequestID = id()
	must(db.ORM.Exec(`CREATE FUNCTION product_fixture_reject() RETURNS trigger LANGUAGE plpgsql
 AS $$ BEGIN RAISE EXCEPTION 'product rollback'; END $$`).Error)
	must(db.ORM.Exec(fmt.Sprintf(`CREATE TRIGGER product_fixture_rollback BEFORE INSERT ON image_tool_requests
 FOR EACH ROW WHEN (NEW.request_id='%s') EXECUTE FUNCTION product_fixture_reject()`, rollback.RequestID)).Error)
	request("POST", path, rollback, "owner", true, 500)
	if count() != before {
		t.Fatal("product rollback left tasks, jobs, receipts or charges")
	}
	must(db.ORM.Exec("DROP TRIGGER product_fixture_rollback ON image_tool_requests").Error)
	invalid = input
	invalid.RequestID = id()
	invalid.ScopeID = "personal:image-tool-owner"
	request("POST", path, invalid, "owner", true, 400)
	if strings.Contains(string(request("GET", path+"/"+batch.Tasks[0].ID+"?scopeId="+input.ScopeID,
		nil, "viewer", false, 200)), "image-tool-frozen-key") {
		t.Fatal("secret in recipe")
	}
}

func enablePosterResolution(t *testing.T, input *generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte, id func() string,
) {
	t.Helper()
	const config = "/api/v1/admin/ecommerce-tools/"
	const tasks = "/api/v1/tools/image-generator/tasks"
	try := *input
	try.Count, try.RequestID = 1, id()
	try.ProductSet = &generation.ProductSetSelection{
		Platform: "taobao", Language: "zh", Mode: "types", ShotTypes: []string{"poster"},
	}
	try.Parameters = map[string]any{"ratio": "16:9", "resolution": "4K"}
	request("POST", tasks, try, "owner", true, 400)
	settings := storefront.EcommerceConfigInput{Version: 1, ModelID: &input.ModelID, Enabled: true,
		TemplateRevision: input.TemplateRevision, Parameters: input.Parameters, AllowResolutionSelection: true}
	request("PUT", config+"product-set", settings, "viewer", true, 403)
	request("PUT", config+"detail-page", settings, "owner", true, 400)
	var saved storefront.EcommerceConfig
	if err := json.Unmarshal(request("PUT", config+"product-set", settings, "owner", true, 200), &saved); err != nil {
		t.Fatal(err)
	}
	if !saved.AllowResolutionSelection || saved.Version != 2 {
		t.Fatal("resolution policy not saved")
	}
	request("POST", tasks, try, "owner", true, 409)
	input.ProductToolVersion, input.Parameters = &saved.Version, try.Parameters
	try.ProductToolVersion = &saved.Version
	try.Parameters = map[string]any{"ratio": "16:9", "resolution": "16K"}
	request("POST", tasks, try, "owner", true, 400)
}

func testSelectedPoster(t *testing.T, input generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte, id func() string,
	waitTask func(string, string) generation.Task,
) {
	t.Helper()
	const path = "/api/v1/tools/image-generator/tasks"
	const planPath = "/api/v1/tools/product-set/plan"
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}

	selection := generation.ProductSetSelection{
		Platform: "taobao", Language: "zh", Mode: "types", ShotTypes: []string{"poster"},
	}
	v2 := input
	v2.ProductSet, v2.RequestID, v2.Count = &selection, id(), 1
	var one generation.ImageToolBatch
	must(json.Unmarshal(request("POST", path, v2, "owner", true, 201), &one))
	if len(one.Tasks) != 1 || one.Tasks[0].ProductSet.Shot != "poster" ||
		one.Tasks[0].ProductSet.Revision != "product-set-types-v3" {
		t.Fatal("incorrect selected shot snapshot")
	}
	waitTask(one.Tasks[0].ID, "succeeded")
	var reused generation.ImageToolReuse
	inputPath := path + "/" + one.Tasks[0].ID + "/input?scopeId=" + v2.ScopeID
	must(json.Unmarshal(request("GET", inputPath, nil, "viewer", false, 200), &reused))
	if reused.Count != 1 || strings.Join(reused.Task.ProductSet.ShotTypes, ",") != "poster" {
		t.Fatal("selected shot was not restored")
	}
	if len(reused.References) != len(input.InputAssetIDs) {
		t.Fatal("wrong number of restored product references")
	}
	for i, asset := range reused.References {
		if asset.ID != input.InputAssetIDs[i] || reused.Task.InputAssetIDs[i] != asset.ID {
			t.Fatal("product reference order changed")
		}
	}
	for _, invalidTypes := range [][]string{nil, {"poster", "poster"}, {"unknown"}} {
		selection.ShotTypes = invalidTypes
		request("POST", planPath, generation.ProductSetPlanInput{ProductSet: selection}, "owner", true, 400)
	}
	v2.ProductSet.ShotTypes = []string{"poster"}
	testStudioProject(t, v2, request, id, waitTask)
	const draftPath = "/api/v1/tools/image-generator/draft"
	draftURL := draftPath + "?scopeId=" + v2.ScopeID + "&context="
	legacy := generation.ImageCreationDraftInput{ScopeID: v2.ScopeID, Context: "new", Data: v2}
	legacy.Data.Prompt = "legacy product draft"
	request("PUT", draftPath, legacy, "owner", true, 200)
	for _, key := range []string{"tool:product-set", "tool:product-retouch", "replica:product-set"} {
		var restored generation.ImageCreationDraft
		must(json.Unmarshal(request("GET", draftURL+key, nil, "owner", false, 200), &restored))
		if restored.Context != key || restored.Revision != 0 ||
			(key == "tool:product-set") != (restored.Data != nil && restored.Data.Prompt == legacy.Data.Prompt) {
			t.Fatal("incorrect legacy draft fallback", key)
		}
	}
	for _, key := range []string{"tool:product-set", "replica:product-set"} {
		body := generation.ImageCreationDraftInput{ScopeID: v2.ScopeID, Context: key, Data: v2}
		body.Data.Prompt = key
		request("PUT", draftPath, body, "viewer", true, 403)
		request("PUT", draftPath, body, "owner", true, 200)
		request("PUT", draftPath, body, "owner", true, 409)
	}
	for _, key := range []string{"tool:product-set", "replica:product-set"} {
		var saved generation.ImageCreationDraft
		must(json.Unmarshal(request("GET", draftURL+key, nil, "owner", false, 200), &saved))
		if saved.Data == nil || saved.Data.Prompt != key {
			t.Fatal("template draft contexts overlapped")
		}
	}
}
