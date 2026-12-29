package httpapitest

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
)

func testStudioProject(
	t *testing.T, in generation.ImageToolInput,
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
	cid := id()
	const canvases = "/api/v1/canvases/"
	project := canvas.StudioProjectInput{Kind: "commerce-drama", Name: "电商短剧", ScopeID: in.ScopeID,
		Brief: "卖点", ProductAssetID: in.InputAssetIDs[0]}
	url := canvases + cid + "/studio-project"
	request("PUT", url, project, "viewer", true, 403)
	request("PUT", url, project, "outside", true, 404)
	for i := 0; i < 2; i++ {
		request("PUT", url, project, "owner", true, 201)
	}
	modified := project
	modified.Brief = "新版"
	request("PUT", url, modified, "owner", true, 409)
	var doc canvas.Document
	decode(request("GET", canvases+cid, nil, "viewer", false, 200), &doc)
	if doc.Canvas.Revision != 1 || len(doc.Nodes) != 3 {
		t.Fatal("project was not created atomically")
	}
	kinds := map[string]bool{}
	for _, n := range doc.Nodes {
		kinds[n.Type] = true
		if n.ID == *doc.Canvas.StudioBriefNodeID && n.Data.Text != project.Brief {
			t.Fatal("team brief lost")
		}
	}
	if !kinds["text"] || !kinds["storyboard"] || !kinds["image"] {
		t.Fatal("team project lost storyboard or product")
	}
	missing := id()
	modified.ProductAssetID = id()
	request("PUT", canvases+missing+"/studio-project", modified, "owner", true, 400)
	request("GET", canvases+missing, nil, "owner", false, 404)
	for _, studio := range []string{"drama", "marketing"} {
		var list struct{ Canvases []canvas.Summary }
		listURL := "/api/v1/canvases?scopeId=" + in.ScopeID + "&studio=" + studio
		decode(request("GET", listURL, nil, "viewer", false, 200), &list)
		if len(list.Canvases) != 1 || list.Canvases[0].ID != cid {
			t.Fatal("shared project missing", studio)
		}
	}
	textOnly := canvas.StudioProjectInput{ScopeID: in.ScopeID, Kind: "marketing", Name: "新品首发", Brief: "开箱短片"}
	textID := id()
	request("PUT", canvases+textID+"/studio-project", textOnly, "owner", true, 201)
	var textDoc canvas.Document
	decode(request("GET", canvases+textID, nil, "viewer", false, 200), &textDoc)
	if len(textDoc.Nodes) != 1 || textDoc.Nodes[0].Data.Text != textOnly.Brief {
		t.Fatal("lost text-only marketing project")
	}
	withRoles := textOnly
	withRoles.Brief = ""
	withRoles.ReferenceAssetID = in.InputAssetIDs[0]
	withRoles.CharacterAssetID = in.InputAssetIDs[1]
	roleID := id()
	request("PUT", canvases+roleID+"/studio-project", withRoles, "owner", true, 201)
	var roleDoc canvas.Document
	decode(request("GET", canvases+roleID, nil, "viewer", false, 200), &roleDoc)
	roles := map[string]string{}
	for _, n := range roleDoc.Nodes {
		roles[n.Name] = n.Data.AssetID
	}
	if roles["角色"] != withRoles.CharacterAssetID || roles["参考图"] != withRoles.ReferenceAssetID {
		t.Fatal("studio material roles changed")
	}
	withRoles.VideoAssetID = in.InputAssetIDs[0]
	rejected := id()
	request("PUT", canvases+rejected+"/studio-project", withRoles, "owner", true, 400)
	request("GET", canvases+rejected, nil, "owner", false, 404)

	const base = "/api/v1/tools/image-generator"
	var templates struct{ Templates []generation.ImageTemplate }
	decode(request("GET", base+"/templates", nil, "owner", false, 200), &templates)
	in.Creation = &generation.ImageCreationSelection{ID: id(), TemplateID: "product-set", StudioProjectID: cid}
	for _, template := range templates.Templates {
		if template.ID == "product-set" {
			in.Creation.TemplateRevision = template.Revision
		}
	}
	in.RequestID = id()
	var result generation.ImageToolBatch
	decode(request("POST", base+"/tasks", in, "owner", true, 201), &result)
	wait(result.Tasks[0].ID, "succeeded")
	var history generation.ImageCreationPage
	historyURL := base + "/creations?scopeId=" + in.ScopeID + "&studioProjectId="
	decode(request("GET", historyURL+cid, nil, "viewer", false, 200), &history)
	if len(history.Creations) != 1 || history.Creations[0].ID != result.CreationID {
		t.Fatal("project output missing")
	}
	decode(request("GET", historyURL+id(), nil, "viewer", false, 200), &history)
	if len(history.Creations) != 0 {
		t.Fatal("foreign project in history")
	}
	draft := generation.ImageCreationDraftInput{ScopeID: in.ScopeID,
		Context: "studio:" + cid + ":product-set", Data: in}
	request("PUT", base+"/draft", draft, "owner", true, 200)
	request("PUT", base+"/draft", draft, "owner", true, 409)
	request("PUT", base+"/draft", draft, "viewer", true, 403)
	in.RequestID = id()
	in.Creation.ID = id()
	in.Creation.StudioProjectID = id()
	request("POST", base+"/tasks", in, "owner", true, 404)
}
