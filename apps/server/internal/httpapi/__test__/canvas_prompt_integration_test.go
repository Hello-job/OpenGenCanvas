package httpapitest

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"testing"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

func exerciseCanvasPromptReferences(t *testing.T, ctx context.Context, db *database.DB, service *canvas.Service, images *generation.Service, model models.Published, finished generation.Task) {
	t.Helper()
	uid := func(n int) string { return fmt.Sprintf("eeeeeeee-0000-4000-8000-%012d", n) }
	user := finished.UserID
	id := uid(1)
	if _, err := service.Create(ctx, user, id, "Prompt references"); err != nil {
		t.Fatal(err)
	}
	lease, err := service.Claim(ctx, user, id, canvas.LeaseInput{SessionID: uid(2)})
	if err != nil {
		t.Fatal(err)
	}
	access := canvas.Access{SessionID: uid(2), Generation: lease.Generation}
	var asset generation.Asset
	if err := db.ORM.Where("user_id = ? AND id <> ?", user, finished.Result.ID).First(&asset).Error; err != nil {
		t.Fatal(err)
	}
	a := canvas.Node{ID: uid(4), Type: "image", SchemaVersion: 1, Name: "A", Size: canvas.Size{Width: 480, Height: 270}, Data: canvas.Data{AssetID: finished.Result.ID}}
	b := a
	b.ID, b.Name, b.Data.AssetID = uid(5), "B", asset.ID
	target := canvas.Node{ID: uid(6), Type: "image", SchemaVersion: 1, Name: "Target", Size: a.Size, Data: canvas.Data{Prompt: "[image 1] then [image 2] and [image 1]", Generation: &canvas.Generation{ModelID: model.ID, TemplateRevision: "apimart-2026-10-22", Parameters: map[string]any{"ratio": "16:9", "resolution": "2K"}, Drafts: map[string]map[string]any{}}, PromptParts: []canvas.PromptPart{{Type: "reference", NodeID: a.ID}, {Type: "text", Text: " then "}, {Type: "reference", NodeID: b.ID}, {Type: "text", Text: " and "}, {Type: "reference", NodeID: a.ID}}}}
	e1 := canvas.Edge{ID: uid(7), Source: a.ID, Target: target.ID, SourcePort: "image", TargetPort: "reference-image", Order: 0}
	e2 := e1
	e2.ID, e2.Source, e2.Order = uid(8), b.ID, 1
	batch := canvas.Batch{Access: access, RequestID: uid(9), Nodes: canvas.NodeBatch{Create: []canvas.Node{a, b, target}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{e1, e2}}}
	// The token and its edge must roll back together if the edge write fails.
	if err := db.ORM.Exec(`CREATE FUNCTION reject_prompt_edge() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture insert rejected'; END $$; CREATE TRIGGER reject_prompt_edge BEFORE INSERT ON canvas_edges FOR EACH ROW EXECUTE FUNCTION reject_prompt_edge()`).Error; err != nil {
		t.Fatal(err)
	}
	_, failed := service.Save(ctx, user, id, batch)
	if err := db.ORM.Exec("DROP TRIGGER reject_prompt_edge ON canvas_edges; DROP FUNCTION reject_prompt_edge()").Error; err != nil {
		t.Fatal(err)
	}
	if failed == nil {
		t.Fatal("edge failure accepted")
	}
	doc, err := service.Get(ctx, user, id)
	if err != nil || len(doc.Nodes) != 0 || doc.Canvas.Revision != 0 {
		t.Fatal("partial prompt committed", err)
	}
	result, err := service.Save(ctx, user, id, batch)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Save(ctx, user, id, batch); err != nil {
		t.Fatal("replay", err)
	}
	doc, err = service.Get(ctx, user, id)
	if err != nil {
		t.Fatal(err)
	}
	for _, node := range doc.Nodes {
		if node.ID == target.ID && !reflect.DeepEqual(node.Data.PromptParts, target.Data.PromptParts) {
			t.Fatal("parts not restored")
		}
	}
	// Sort requires matching placeholder changes in the same versioned batch.
	e1.Order, e2.Order = 1, 0
	reorder := canvas.Batch{Access: access, RequestID: uid(10), BaseRevision: result.Canvas.Revision, Edges: canvas.EdgeBatch{Update: []canvas.EdgeUpdate{{ID: e1.ID, Changes: e1}, {ID: e2.ID, Changes: e2}}}}
	if _, err := service.Save(ctx, user, id, reorder); !errors.Is(err, canvas.ErrInvalid) {
		t.Fatal("stale placeholder accepted", err)
	}
	target.Data.Prompt = "[image 2] then [image 1] and [image 2]"
	reorder.Nodes.Update = []canvas.NodeUpdate{{ID: target.ID, Changes: canvas.NodeChanges{Data: &target.Data}}}
	if _, err := service.Save(ctx, "images-test-other", id, reorder); err == nil {
		t.Fatal("cross account save accepted")
	}
	stale := reorder
	stale.Access.Generation++
	if _, err := service.Save(ctx, user, id, stale); !errors.Is(err, canvas.ErrReadOnly) {
		t.Fatal("stale generation accepted", err)
	}
	result, err = service.Save(ctx, user, id, reorder)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Save(ctx, user, id, canvas.Batch{Access: access, RequestID: uid(11), BaseRevision: 1, Edges: canvas.EdgeBatch{Delete: []string{e1.ID}}}); !errors.Is(err, canvas.ErrConflict) {
		t.Fatal("stale revision accepted", err)
	}
	if _, err := service.Save(ctx, user, id, canvas.Batch{Access: access, RequestID: uid(12), BaseRevision: result.Canvas.Revision, Edges: canvas.EdgeBatch{Delete: []string{e1.ID}}}); !errors.Is(err, canvas.ErrInvalid) {
		t.Fatal("dangling token accepted", err)
	}
	input := generation.Input{CanvasID: id, CanvasRevision: result.Canvas.Revision, SessionID: access.SessionID, LeaseGeneration: access.Generation, RequestID: uid(13), NodeID: target.ID, ModelID: model.ID, TemplateRevision: target.Data.Generation.TemplateRevision, Prompt: target.Data.Prompt, Parameters: target.Data.Generation.Parameters, InputAssetIDs: []string{asset.ID, finished.Result.ID}}
	tampered := input
	tampered.InputAssetIDs = []string{finished.Result.ID, asset.ID}
	if _, err := images.Create(ctx, user, tampered); !errors.Is(err, canvas.ErrConflict) {
		t.Fatal("wrong asset order accepted", err)
	}
	task, err := images.Create(ctx, user, input)
	if err != nil {
		t.Fatal("ordered execution", err)
	}
	if task.Prompt != input.Prompt || !reflect.DeepEqual(task.InputAssetIDs, input.InputAssetIDs) {
		t.Fatal("wrong frozen input")
	}
	var jobs int64
	if err := db.ORM.Table("river_job").Where("args->>'taskId' = ?", task.ID).Count(&jobs).Error; err != nil || jobs != 1 {
		t.Fatal("task not transactionally enqueued", jobs, err)
	}
	if _, err := images.Create(ctx, user, input); err != nil {
		t.Fatal("task replay", err)
	}
	// A forged source ID cannot borrow a resource from a different canvas.
	target.Data.PromptParts[0].NodeID = uid(99)
	forged := canvas.Batch{Access: access, RequestID: uid(14), BaseRevision: result.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: target.ID, Changes: canvas.NodeChanges{Data: &target.Data}}}}}
	if _, err := service.Save(ctx, user, id, forged); !errors.Is(err, canvas.ErrInvalid) {
		t.Fatal("foreign reference accepted", err)
	}
	// Removing a reference and its edge together remains a valid atomic save.
	target.Data.PromptParts = []canvas.PromptPart{{Type: "text", Text: " then "}, {Type: "reference", NodeID: b.ID}, {Type: "text", Text: " and "}}
	target.Data.Prompt = " then [image 1] and "
	del := canvas.Batch{Access: access, RequestID: uid(15), BaseRevision: result.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: target.ID, Changes: canvas.NodeChanges{Data: &target.Data}}}}, Edges: canvas.EdgeBatch{Delete: []string{e1.ID}}}
	if _, err := service.Save(ctx, user, id, del); err != nil {
		t.Fatal(err)
	}
	// Execution uses the same locked graph path as ordinary saves.
	if err := db.ORM.Transaction(func(tx *gorm.DB) error {
		_, err := service.Execution(tx, user, id, target.ID, result.Canvas.Revision+1, access)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	// The accepted graph is not authority to exceed the selected model's input
	// contract. These calls bypass the browser and must leave no task or job.
	for index, templateID := range []string{"apimart:imagen-4.0-apimart", "apimart:seedance-1.5-pro"} {
		var template models.Template
		for _, candidate := range models.Catalog() {
			if candidate.ID == templateID {
				template = candidate
			}
		}
		if template.Execution == nil {
			t.Fatal("missing model input contract", templateID)
		}
		published, err := images.Models.SaveModel(ctx, "", models.ModelInput{ConnectionID: model.ConnectionID, TemplateID: templateID, Enabled: imagePtr(true)})
		if err != nil {
			t.Fatal(err)
		}
		publishScenarioModel(t, images.Models, published.ID)
		catalog, err := images.Models.Public(ctx)
		if err != nil {
			t.Fatal(err)
		}
		found := false
		for _, public := range catalog {
			if public.ID == published.ID {
				found = true
				if public.MaxImages != template.Execution.MaxImages || public.MaxImages != index {
					t.Fatal("public input limit differs from dispatch", public)
				}
			}
		}
		if !found {
			t.Fatal("published model missing")
		}
		parameters := map[string]any{}
		for _, field := range template.Fields {
			parameters[field.Key] = field.Default
		}
		limited := canvas.Node{ID: uid(50 + index*10), Type: template.Kind, SchemaVersion: 1, Name: "Limited input", Size: a.Size, Data: canvas.Data{Prompt: "[image 1] and [image 2]", PromptParts: []canvas.PromptPart{{Type: "reference", NodeID: a.ID}, {Type: "text", Text: " and "}, {Type: "reference", NodeID: b.ID}}, Generation: &canvas.Generation{ModelID: published.ID, TemplateRevision: template.Revision, Parameters: parameters, Drafts: map[string]map[string]any{}}}}
		left, right := e1, e2
		left.ID, left.Target, left.Order = uid(51+index*10), limited.ID, 0
		right.ID, right.Target, right.Order = uid(52+index*10), limited.ID, 1
		saved, err := service.Save(ctx, user, id, canvas.Batch{Access: access, RequestID: uid(53 + index*10), BaseRevision: result.Canvas.Revision + 1 + int64(index), Nodes: canvas.NodeBatch{Create: []canvas.Node{limited}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{left, right}}})
		if err != nil {
			t.Fatal("incompatible draft must remain saveable", err)
		}
		overLimit := generation.Input{CanvasID: id, CanvasRevision: saved.Canvas.Revision, SessionID: access.SessionID, LeaseGeneration: access.Generation, RequestID: uid(54 + index*10), NodeID: limited.ID, ModelID: published.ID, TemplateRevision: template.Revision, Prompt: limited.Data.Prompt, Parameters: parameters, InputAssetIDs: []string{finished.Result.ID, asset.ID}}
		var jobsBefore int64
		if err := db.ORM.Table("river_job").Count(&jobsBefore).Error; err != nil {
			t.Fatal(err)
		}
		if template.Kind == "video" {
			_, err = images.CreateVideo(ctx, user, overLimit)
		} else {
			_, err = images.Create(ctx, user, overLimit)
		}
		if !errors.Is(err, models.ErrInvalid) {
			t.Fatal("over-limit model input accepted", templateID, err)
		}
		var tasks, jobsAfter int64
		if err := db.ORM.Model(&generation.Task{}).Where("user_id = ? AND request_id = ?", user, overLimit.RequestID).Count(&tasks).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.ORM.Table("river_job").Count(&jobsAfter).Error; err != nil {
			t.Fatal(err)
		}
		if tasks != 0 || jobsAfter != jobsBefore {
			t.Fatal("rejected input created work", tasks, jobsBefore, jobsAfter)
		}
	}
}
