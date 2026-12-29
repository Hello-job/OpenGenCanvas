package httpapitest

import (
	"encoding/json"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
)

func testImageCreations(t *testing.T, db *database.DB, in generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte,
	id func() string, wait func(string, string) generation.Task,
) {
	t.Helper()
	decode := func(raw []byte, out any) {
		t.Helper()
		if err := json.Unmarshal(raw, out); err != nil {
			t.Fatal(err)
		}
	}
	const base = "/api/v1/tools/image-generator"
	in.Creation = &generation.ImageCreationSelection{ID: id(), TemplateID: "free", TemplateRevision: "free-v1"}
	in.RequestID, in.Count, in.Prompt = id(), 2, "创作第一版"
	in.Style, in.ProductSet, in.ProductToolVersion = nil, nil, nil
	var batch generation.ImageToolBatch
	decode(request("POST", base+"/tasks", in, "owner", true, 201), &batch)
	if batch.CreationID != in.Creation.ID || batch.VersionID == "" {
		t.Fatal("version missing from receipt")
	}
	for _, task := range batch.Tasks {
		wait(task.ID, "succeeded")
	}
	var first generation.ImageCreation
	detail := base + "/creations/" + batch.CreationID + "?scopeId=" + in.ScopeID
	decode(request("GET", detail, nil, "viewer", false, 200), &first)
	if first.Revision != 1 || len(first.Versions) != 1 || len(first.Versions[0].Tasks) != 2 {
		t.Fatal("incomplete initial creation")
	}
	request("GET", detail, nil, "outside", false, 404)
	var replay generation.ImageToolBatch
	decode(request("POST", base+"/tasks", in, "owner", true, 201), &replay)
	if replay.VersionID != batch.VersionID || replay.Tasks[0].ID != batch.Tasks[0].ID {
		t.Fatal("replay duplicated version")
	}
	decode(request("GET", base+"/requests/"+in.RequestID+"?scopeId="+in.ScopeID, nil, "owner", false, 200), &replay)
	if replay.VersionID != batch.VersionID {
		t.Fatal("lost-response receipt omitted version")
	}
	next := in
	selection := *in.Creation
	next.Creation = &selection
	next.RequestID, next.Prompt = id(), "只改第二张"
	selection.Revision, selection.BaseVersionID, selection.Slots = 1, batch.VersionID, []int{2}
	var second generation.ImageToolBatch
	request("POST", base+"/tasks", next, "viewer", true, 403)
	decode(request("POST", base+"/tasks", next, "owner", true, 201), &second)
	if len(second.Tasks) != 1 {
		t.Fatal("unchanged slot was regenerated")
	}
	wait(second.Tasks[0].ID, "succeeded")
	var current generation.ImageCreation
	decode(request("GET", detail, nil, "viewer", false, 200), &current)
	if len(current.Versions) != 2 || current.Versions[0].Tasks[0].ID != batch.Tasks[0].ID ||
		current.Versions[0].Tasks[1].ID != second.Tasks[0].ID {
		t.Fatal("version did not preserve sibling")
	}
	if current.FinalVersionID == nil || *current.FinalVersionID != second.VersionID {
		t.Fatal("latest successful version not selected")
	}
	var pinned generation.ImageCreation
	patch := generation.ImageCreationUpdate{ScopeID: in.ScopeID, Revision: 2, FinalVersionID: batch.VersionID}
	request("PATCH", base+"/creations/"+batch.CreationID, patch, "viewer", true, 403)
	decode(request("PATCH", base+"/creations/"+batch.CreationID, patch, "owner", true, 200), &pinned)
	if pinned.Revision != 3 || *pinned.FinalVersionID != batch.VersionID {
		t.Fatal("explicit final version not retained")
	}
	next.RequestID = id()
	request("POST", base+"/tasks", next, "owner", true, 409)
	request("PATCH", base+"/creations/"+batch.CreationID, patch, "owner", true, 409)
	other := generation.ImageCreationUpdate{ScopeID: in.ScopeID, Revision: 3, FinalVersionID: id()}
	request("PATCH", base+"/creations/"+batch.CreationID, other, "owner", true, 404)
	for _, table := range []string{"image_creation_versions", "image_creation_slots"} {
		column := "id"
		if table == "image_creation_slots" {
			column = "version_id"
		}
		err := db.ORM.Exec("UPDATE "+table+" SET "+column+"="+column+" WHERE "+column+"=?", batch.VersionID).Error
		if err == nil {
			t.Fatal("version snapshot was mutable")
		}
	}
	var page generation.ImageCreationPage
	decode(request("GET", base+"/creations?scopeId="+in.ScopeID, nil, "viewer", false, 200), &page)
	if len(page.Creations) != 1 {
		t.Fatal("creation list duplicated versions")
	}
	legacy := request("GET", base+"/tasks?scopeId="+in.ScopeID+"&legacy=true", nil, "viewer", false, 200)
	if strings.Contains(string(legacy), batch.Tasks[0].ID) {
		t.Fatal("new version leaked into legacy history")
	}
	// A late version-slot failure must roll tasks, queue jobs and receipt back too.
	counts := func() [4]int64 {
		var values [4]int64
		for i, table := range []string{"image_tasks", "river_job", "image_creation_versions", "image_tool_requests"} {
			if err := db.ORM.Table(table).Count(&values[i]).Error; err != nil {
				t.Fatal(err)
			}
		}
		return values
	}
	before := counts()
	if err := db.ORM.Exec(`CREATE FUNCTION creation_fixture_reject() RETURNS trigger LANGUAGE plpgsql
	 AS $$ BEGIN RAISE EXCEPTION 'fixture creation rollback'; END $$`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.ORM.Exec(`CREATE TRIGGER creation_fixture_rollback BEFORE INSERT ON image_creation_slots
	 FOR EACH ROW EXECUTE FUNCTION creation_fixture_reject()`).Error; err != nil {
		t.Fatal(err)
	}
	failed := in
	failedSelection := *in.Creation
	failedSelection.ID = id()
	failed.Creation, failed.RequestID = &failedSelection, id()
	request("POST", base+"/tasks", failed, "owner", true, 500)
	if counts() != before {
		t.Fatal("version acceptance did not roll back tasks/jobs/receipt")
	}
	request("GET", base+"/creations/"+failedSelection.ID+"?scopeId="+in.ScopeID, nil, "owner", false, 404)
	if err := db.ORM.Exec("DROP TRIGGER creation_fixture_rollback ON image_creation_slots").Error; err != nil {
		t.Fatal(err)
	}
	testImageDrafts(t, in, request)
	testProductImageVersions(t, in, request, id, wait)
	// Rejecting task input rolls creation, version, receipt and jobs back together.
	broken := in
	broken.RequestID = id()
	c := *in.Creation
	c.ID = id()
	broken.Creation = &c
	broken.ModelID = id()
	request("POST", base+"/tasks", broken, "owner", true, 404)
	request("GET", base+"/creations/"+c.ID+"?scopeId="+in.ScopeID, nil, "owner", false, 404)
}

func testImageDrafts(t *testing.T, in generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte,
) {
	t.Helper()
	const path = "/api/v1/tools/image-generator/draft"
	body := generation.ImageCreationDraftInput{ScopeID: in.ScopeID, Context: "new", Data: in}
	var out generation.ImageCreationDraft
	decode := func(raw []byte) {
		t.Helper()
		if err := json.Unmarshal(raw, &out); err != nil {
			t.Fatal(err)
		}
	}
	request("PUT", path, body, "viewer", true, 403)
	decode(request("PUT", path, body, "owner", true, 200))
	if out.Revision != 1 || out.Data.Prompt != in.Prompt || len(out.References) != len(in.InputAssetIDs) {
		t.Fatal("draft not persisted")
	}
	request("PUT", path, body, "owner", true, 409)
	body.Revision = 1
	body.Data.Prompt = "保留后来输入"
	decode(request("PUT", path, body, "owner", true, 200))
	decode(request("GET", path+"?scopeId="+in.ScopeID+"&context=new", nil, "owner", false, 200))
	if out.Revision != 2 || out.Data.Prompt != "保留后来输入" {
		t.Fatal("draft recovery lost input")
	}
	request("GET", path+"?scopeId="+in.ScopeID+"&context=new", nil, "outside", false, 404)
}

func testProductImageVersions(t *testing.T, in generation.ImageToolInput,
	request func(string, string, any, string, bool, int) []byte,
	id func() string, wait func(string, string) generation.Task,
) {
	t.Helper()
	const path = "/api/v1/tools/image-generator"
	var template generation.ImageTemplate
	var catalog struct {
		Templates []generation.ImageTemplate `json:"templates"`
	}
	if err := json.Unmarshal(request("GET", path+"/templates", nil, "owner", false, 200), &catalog); err != nil {
		t.Fatal(err)
	}
	for _, item := range catalog.Templates {
		if item.ID == "detail-page" {
			template = item
		}
	}
	selection := generation.ProductSetSelection{Tool: "detail-page", Platform: "amazon", Language: "en",
		Mode: "custom", Layout: "aplus-web", Modules: []string{"hero", "core", "usageScene"}}
	plan, err := generation.PlanProductSet(generation.ProductSetPlanInput{
		ProductSet: selection, Prompt: in.Prompt})
	if err != nil {
		t.Fatal(err)
	}
	version := int64(1)
	in.ProductSet, in.ProductToolVersion, in.Count = &selection, &version, len(plan.Shots)
	in.Creation = &generation.ImageCreationSelection{
		ID: id(), TemplateID: template.ID, TemplateRevision: template.Revision}
	in.RequestID = id()
	var first generation.ImageToolBatch
	if err := json.Unmarshal(request("POST", path+"/tasks", in, "owner", true, 201), &first); err != nil {
		t.Fatal(err)
	}
	for _, task := range first.Tasks {
		wait(task.ID, "succeeded")
	}
	in.Creation.Revision, in.Creation.BaseVersionID, in.Creation.Slots = 1, first.VersionID, []int{2}
	in.RequestID, in.Prompt = id(), "调整第二模块"
	var second generation.ImageToolBatch
	if err := json.Unmarshal(request("POST", path+"/tasks", in, "owner", true, 201), &second); err != nil {
		t.Fatal(err)
	}
	if len(second.Tasks) != 1 || second.Tasks[0].ProductSet.Index != 2 {
		t.Fatal("selective product generation lost module position")
	}
	wait(second.Tasks[0].ID, "succeeded")
	var result generation.ImageCreation
	raw := request("GET", path+"/creations/"+first.CreationID+"?scopeId="+in.ScopeID, nil, "owner", false, 200)
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatal(err)
	}
	latest := result.Versions[0]
	if len(latest.Tasks) != 3 || latest.Tasks[0].ID != first.Tasks[0].ID ||
		latest.Tasks[1].ID != second.Tasks[0].ID || latest.Input.ProductSet.Layout != "aplus-web" {
		t.Fatal("product version lost inherited modules or layout")
	}
}
