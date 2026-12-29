package httpapitest

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func setupEcommerceConfiguration(t *testing.T, input generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte, submits func() int32,
) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const path = "/api/v1/admin/ecommerce-tools"
	request("GET", path, nil, "", false, 401)
	request("GET", path, nil, "viewer", false, 403)
	var before storefront.EcommerceAdminPage
	must(json.Unmarshal(request("GET", path, nil, "owner", false, 200), &before))
	if len(before.Tools) != 5 {
		t.Fatal("missing persisted tool defaults")
	}
	posts := submits()
	for _, tool := range storefront.EcommerceTools {
		in := storefront.EcommerceConfigInput{Version: 0, ModelID: &input.ModelID, Enabled: true,
			TemplateRevision: input.TemplateRevision, Parameters: input.Parameters}
		request("PUT", path+"/"+tool, in, "viewer", true, 403)
		request("PUT", path+"/"+tool, in, "owner", false, 403)
		bad := in
		bad.Parameters = map[string]any{"resolution": "unsupported", "ratio": "16:9"}
		request("PUT", path+"/"+tool, bad, "owner", true, 400)
		bad = in
		bad.TemplateRevision = "stale"
		request("PUT", path+"/"+tool, bad, "owner", true, 409)
		var saved storefront.EcommerceConfig
		must(json.Unmarshal(request("PUT", path+"/"+tool, in, "owner", true, 200), &saved))
		if saved.Version != 1 || saved.ModelID == nil || *saved.ModelID != input.ModelID {
			t.Fatal("binding not saved")
		}
		request("PUT", path+"/"+tool, in, "owner", true, 409)
	}
	var public struct {
		Tools []storefront.EcommercePublicConfig `json:"tools"`
	}
	must(json.Unmarshal(request("GET", "/api/v1/tools/ecommerce/configuration", nil, "viewer", false, 200), &public))
	if len(public.Tools) != 5 {
		t.Fatal("public bindings incomplete")
	}
	for _, tool := range public.Tools {
		if !tool.Available || tool.Model == nil || tool.Model.ID != input.ModelID || tool.Version != 1 {
			t.Fatal("public binding not consumed")
		}
	}
	if submits() != posts {
		t.Fatal("saving or reading ecommerce settings called provider")
	}
}

func testEcommerceConfigurationIntegration(
	t *testing.T, db *database.DB, directory *storefront.Service,
	input generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte, id func() string, submits func() int32,
) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const admin = "/api/v1/admin/ecommerce-tools/"
	const tasks = "/api/v1/tools/image-generator/tasks"
	posts := submits()
	var stored generation.Task
	must(db.ORM.Where("scope_id=? AND product_set->>'tool'='product-recolor'", input.ScopeID).First(&stored).Error)
	var snapshot generation.ProductSetSnapshot
	must(json.Unmarshal([]byte(stored.ProductSetJSON), &snapshot))
	input.RequestID, input.Count, input.Prompt = snapshot.BatchID, 1, stored.UserPrompt
	input.ProductSet, input.ProductToolVersion = &snapshot.ProductSetSelection, snapshot.ConfigurationVersion
	if input.ProductToolVersion == nil || *input.ProductToolVersion != 1 {
		t.Fatal("binding version not frozen")
	}
	quote := credits.QuoteInput{ScopeID: input.ScopeID, ModelID: input.ModelID,
		TemplateRevision: input.TemplateRevision, Parameters: input.Parameters, Prompt: "quote product image",
		ProductTool: "product-recolor", ProductToolVersion: input.ProductToolVersion}
	request("POST", "/api/v1/credit-quotes", quote, "viewer", true, 403)
	request("POST", "/api/v1/credit-quotes", quote, "owner", true, 200)
	badQuote := quote
	badQuote.Parameters = map[string]any{"resolution": "4K", "ratio": "16:9"}
	request("POST", "/api/v1/credit-quotes", badQuote, "owner", true, 400)
	badQuote = quote
	badQuote.ModelID = id()
	request("POST", "/api/v1/credit-quotes", badQuote, "owner", true, 409)
	for _, mode := range []string{"model", "parameters", "version"} {
		bad := input
		bad.RequestID = id()
		switch mode {
		case "model":
			bad.ModelID = id()
		case "parameters":
			bad.Parameters = map[string]any{"resolution": "4K", "ratio": "16:9"}
		case "version":
			bad.ProductToolVersion = nil
		}
		want := 409
		if mode == "parameters" {
			want = 400
		}
		request("POST", tasks, bad, "owner", true, want)
	}
	in := storefront.EcommerceConfigInput{Version: 1, ModelID: &input.ModelID, Enabled: false,
		TemplateRevision: input.TemplateRevision, Parameters: input.Parameters}
	request("PUT", admin+"product-recolor", in, "owner", true, 200)
	// Accepted requests restore their original tasks even after the feature is disabled.
	var replay generation.ImageToolBatch
	must(json.Unmarshal(request("POST", tasks, input, "owner", true, 201), &replay))
	if len(replay.Tasks) != 1 || replay.Tasks[0].ID != stored.ID ||
		*replay.Tasks[0].ProductSet.ConfigurationVersion != 1 {
		t.Fatal("accepted task changed with current binding")
	}
	bad := input
	bad.RequestID = id()
	request("POST", tasks, bad, "owner", true, 409)
	version := int64(2)
	bad.ProductToolVersion = &version
	request("POST", tasks, bad, "owner", true, 422)
	var public struct {
		Tools []storefront.EcommercePublicConfig `json:"tools"`
	}
	must(json.Unmarshal(request("GET", "/api/v1/tools/ecommerce/configuration", nil, "owner", false, 200), &public))
	for _, tool := range public.Tools {
		if tool.Tool == "product-recolor" && (tool.Available || tool.Model != nil) {
			t.Fatal("disabled feature fell back")
		}
	}
	in.Version, in.Enabled = 2, true
	request("PUT", admin+"product-recolor", in, "owner", true, 200)
	// A database write failure cannot advance the saved revision.
	must(db.ORM.Exec(`CREATE FUNCTION reject_ecommerce_fixture() RETURNS trigger LANGUAGE plpgsql
 AS $$ BEGIN RAISE EXCEPTION 'ecommerce rollback'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER ecommerce_fixture BEFORE UPDATE ON ecommerce_tool_configs
 FOR EACH ROW WHEN (NEW.tool='product-retouch') EXECUTE FUNCTION reject_ecommerce_fixture()`).Error)
	in.Version, in.Enabled = 1, false
	request("PUT", admin+"product-retouch", in, "owner", true, 500)
	var unchanged storefront.EcommerceConfig
	must(db.ORM.First(&unchanged, "tool=?", "product-retouch").Error)
	if unchanged.Version != 1 || !unchanged.Enabled {
		t.Fatal("failed save altered configuration")
	}
	must(db.ORM.Exec("DROP TRIGGER ecommerce_fixture ON ecommerce_tool_configs").Error)

	// Published model changes invalidate bindings until an administrator reviews them.
	var published models.Published
	must(db.ORM.First(&published, "id=?", input.ModelID).Error)
	overrides := map[string]models.ParameterOverride{"resolution": {Default: "4K"}}
	change := models.ModelInput{Version: published.Version, ConnectionID: published.ConnectionID,
		TemplateID: published.TemplateID, Name: published.Name, Enabled: imagePtr(true), Overrides: &overrides}
	request("PUT", "/api/v1/admin/models/"+published.ID, change, "owner", true, 200)
	// The old price cannot make a new channel revision available. Only after the
	// new revision is listed can the tools report that their binding is stale.
	must(json.Unmarshal(request("GET", "/api/v1/tools/ecommerce/configuration", nil, "owner", false, 200), &public))
	for _, tool := range public.Tools {
		if tool.Available || tool.Reason != "model_unavailable" {
			t.Fatalf("%s exposed an unpriced model revision: available=%v reason=%s",
				tool.Tool, tool.Available, tool.Reason)
		}
	}
	publishScenarioModel(t, directory, published.ID)
	must(json.Unmarshal(request("GET", "/api/v1/tools/ecommerce/configuration", nil, "owner", false, 200), &public))
	for _, tool := range public.Tools {
		if tool.Available || tool.Reason != "model_changed" {
			t.Fatal("model revision silently updated binding")
		}
	}
	var catalog struct {
		Models []models.PublicModel `json:"models"`
	}
	must(json.Unmarshal(request("GET", "/api/v1/models", nil, "owner", false, 200), &catalog))
	current := catalog.Models[0]
	for _, tool := range storefront.EcommerceTools {
		row := storefront.EcommerceConfig{}
		must(db.ORM.First(&row, "tool=?", tool).Error)
		in.Version, in.Enabled, in.TemplateRevision = row.Version, true, current.Revision
		request("PUT", admin+tool, in, "owner", true, 200)
	}
	request("POST", tasks, input, "owner", true, 201)
	if submits() != posts {
		t.Fatal("configuration changes or idempotent replay dispatched paid work")
	}
}
