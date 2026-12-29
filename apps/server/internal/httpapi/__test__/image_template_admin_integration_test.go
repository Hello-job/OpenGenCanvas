package httpapitest

import (
	"bytes"
	"encoding/json"
	"github.com/gin-gonic/gin"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"strings"
	"testing"
)

func testImageTemplateManagement(t *testing.T, db *database.DB, in generation.ImageToolInput,
	request func(string,
		string,
		any,
		string,
		bool,
		int) []byte,
	id func() string,
	wait func(string,
		string) generation.Task,
	router *gin.Engine, tokens map[string]string, picture []byte,
) {
	t.Helper()
	const base = "/api/v1/admin/image-templates"
	const public = "/api/v1/tools/image-generator"
	decode := func(raw []byte, value any) {
		t.Helper()
		if err := json.Unmarshal(raw, value); err != nil {
			t.Fatal(err)
		}
	}
	var page generation.ImageTemplateAdminPage
	request("GET", base, nil, "viewer", false, 403)
	decode(request("GET", base, nil, "owner", false, 200), &page)
	if page.Total != 7 {
		t.Fatal("initial templates not migrated")
	}
	cover := testTemplateCoverUpload(t, router, tokens, id(), picture, request)
	input := generation.ImageTemplateSaveInput{Draft: generation.ImageTemplate{Name: "春季海报",
		Category:      "social",
		Prompt:        "Editorial {{scene}}.",
		DefaultPrompt: "新品发布",
		DefaultCount:  2,
		MinReferences: 0,
		MaxReferences: 2,
		PreviewURL:    cover.URL,
		Variables: []generation.ImageTemplateVariable{{Key: "scene",
			Label:        "场景",
			Required:     true,
			DefaultValue: "spring",
			Options: []string{"spring",
				"winter"}}}}}
	request("POST", base, input, "owner", false, 403)
	request("POST", base, input, "viewer", true, 403)
	var row generation.ImageTemplateConfig
	decode(request("POST", base, input, "owner", true, 200), &row)
	if row.ID == "" || row.PublishedRevision != nil || row.Enabled {
		t.Fatal("saving draft published a template")
	}
	publicList := func() string { return string(request("GET", public+"/templates", nil, "viewer", false, 200)) }
	if strings.Contains(publicList(), row.ID) {
		t.Fatal("unpublished draft leaked")
	}
	request("GET", cover.URL, nil, "viewer", false, 404)
	path := base + "/" + row.ID
	decode(request("POST",
		path+"/publication",
		generation.ImageTemplateAction{Version: row.Version},
		"owner",
		true,
		200),
		&row)
	if !row.Enabled || row.Published == nil || !strings.Contains(publicList(), row.ID) {
		t.Fatal("publication missing from catalog")
	}
	request("GET", cover.URL, nil, "viewer", false, 200)
	initial := *row.Published
	generated := in
	generated.RequestID, generated.Prompt, generated.Count = id(), "launch", 1
	generated.ProductSet, generated.ProductToolVersion, generated.Style = nil, nil, nil
	generated.Creation = &generation.ImageCreationSelection{ID: id(),
		TemplateID:       row.ID,
		TemplateRevision: initial.Revision,
		Values:           map[string]string{"scene": "spring"}}
	var batch generation.ImageToolBatch
	decode(request("POST", public+"/tasks", generated, "owner", true, 201), &batch)
	task := wait(batch.Tasks[0].ID, "succeeded")
	if !strings.Contains(task.Prompt, "Editorial spring.") || task.UserPrompt != "launch" {
		t.Fatal("published variables not consumed or original prompt lost")
	}
	update := generation.ImageTemplateSaveInput{Version: row.Version, SortOrder: 321, Draft: row.Draft}
	update.Draft.Prompt = "Second {{scene}}."
	decode(request("PUT", path, update, "owner", true, 200), &row)
	request("PUT", path, update, "owner", true, 409)
	if !strings.Contains(publicList(), initial.Revision) || strings.Contains(publicList(), "Second {{scene}}.") {
		t.Fatal("draft changed published content")
	}
	decode(request("POST",
		path+"/publication",
		generation.ImageTemplateAction{Version: row.Version},
		"owner",
		true,
		200),
		&row)
	if row.Published.Revision == initial.Revision {
		t.Fatal("publication overwrote a revision")
	}
	old := generated
	old.RequestID = id()
	selection := *generated.Creation
	selection.ID = id()
	old.Creation = &selection
	request("POST", public+"/tasks", old, "owner", true, 409)
	disabled := false
	decode(request("POST",
		path+"/publication",
		generation.ImageTemplateAction{Version: row.Version,
			Enabled: &disabled},
		"owner",
		true,
		200),
		&row)
	if strings.Contains(publicList(), row.ID) {
		t.Fatal("disabled template still discoverable")
	}
	var replay generation.ImageToolBatch
	decode(request("POST", public+"/tasks", generated, "owner", true, 201), &replay)
	if replay.VersionID != batch.VersionID || replay.Tasks[0].ID != task.ID {
		t.Fatal("template update broke accepted request replay")
	}
	var creation generation.ImageCreation
	decode(request("GET",
		public+"/creations/"+batch.CreationID+"?scopeId="+in.ScopeID,
		nil,
		"viewer",
		false,
		200),
		&creation)
	if creation.Versions[0].Template.Prompt != initial.Prompt ||
		creation.Versions[0].Input.Creation.Values["scene"] != "spring" {
		t.Fatal("old creation snapshot changed")
	}
	var detail generation.ImageTemplateDetail
	decode(request("GET", path, nil, "owner", false, 200), &detail)
	if len(detail.Revisions) != 2 {
		t.Fatal("publication history lost")
	}
	if err := db.ORM.Exec("UPDATE image_template_revisions SET snapshot=snapshot WHERE revision=?",
		initial.Revision).Error; err == nil {
		t.Fatal("published snapshot mutable")
	}
	bad := update
	bad.Version = row.Version
	bad.Draft.Variables = append([]generation.ImageTemplateVariable{}, update.Draft.Variables...)
	bad.Draft.Variables[0].Key = "unknown"
	request("PUT", path, bad, "owner", true, 400)
	bad = update
	bad.Version = row.Version
	bad.Draft.PreviewURL = "https://untrusted.example/cover.png"
	request("PUT", path, bad, "owner", true, 400)
	// A failed revision insert must leave publication, availability and CAS version unchanged.
	if err := db.ORM.Exec(`CREATE FUNCTION template_fixture_reject() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'fixture publication rollback'; END $$`).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.ORM.Exec(`CREATE TRIGGER template_fixture_rollback BEFORE INSERT ON image_template_revisions
 FOR EACH ROW EXECUTE FUNCTION template_fixture_reject()`).Error; err != nil {
		t.Fatal(err)
	}
	request("POST", path+"/publication", generation.ImageTemplateAction{Version: row.Version}, "owner", true, 500)
	decode(request("GET", path, nil, "owner", false, 200), &detail)
	if detail.Template.Version != row.Version || detail.Template.Enabled {
		t.Fatal("publication failure did not roll back")
	}
	if err := db.ORM.Exec("DROP TRIGGER template_fixture_rollback ON image_template_revisions").Error; err != nil {
		t.Fatal(err)
	}
}
func testTemplateCoverUpload(t *testing.T, router *gin.Engine, tokens map[string]string, requestID string, data []byte,
	request func(string, string, any, string, bool, int) []byte,
) assets.Asset {
	t.Helper()
	upload := func(actor string, want int) []byte {
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		if err := form.WriteField("requestId", requestID); err != nil {
			t.Fatal(err)
		}
		file, err := form.CreateFormFile("file", "cover.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = file.Write(data); err != nil {
			t.Fatal(err)
		}
		if err = form.Close(); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", "/api/v1/admin/image-template-covers", &body)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("Origin", "http://127.0.0.1:3031")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("cover upload: %d want %d: %s", out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	upload("viewer", 403)
	var cover, replay assets.Asset
	if err := json.Unmarshal(upload("owner", 201), &cover); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(upload("owner", 201), &replay); err != nil {
		t.Fatal(err)
	}
	if cover.ID != replay.ID {
		t.Fatal("cover upload replay duplicated assets")
	}
	request("GET", cover.URL, nil, "owner", false, 200)
	return cover
}
