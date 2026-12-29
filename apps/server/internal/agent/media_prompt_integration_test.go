package agent

import (
	"testing"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/models"
)

func testCanvasPromptReferencePersistence(t *testing.T, f *orchestrationFixture,
	connection, assetID string, imageSelection MediaSelection) {
	t.Helper()
	s, ctx := f.s, f.ctx
	for _, tc := range []struct {
		name, kind, prompt, want string
		mentions                 int
	}{
		{"structured_image", "image", "Image 1 主体，参考图1 的颜色", "[image 1] 主体，[image 1] 的颜色", 2},
		{"structured_video", "video", "Image 1 主体，参考图1 的颜色", "[image 1] 主体，[image 1] 的颜色", 2},
		{"automatic_prefix", "image", "以参考图为起点\n保留构图", "[image 1] 以参考图为起点\n保留构图", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			selection := imageSelection
			if tc.kind == "video" {
				yes := true
				model, err := s.Models.SaveModel(ctx, "", models.ModelInput{
					ConnectionID: connection, TemplateID: "apimart:seedance-2.5", Enabled: &yes,
				})
				requireOrchestration(t, err)
				listFixtureModel(t, f, model.ID)
				catalog, err := s.Models.Public(ctx)
				requireOrchestration(t, err)
				for _, item := range catalog {
					if item.ID == model.ID {
						selection = MediaSelection{ID: item.ID, Revision: item.Revision}
					}
				}
			}
			canvases := canvas.New(s.DB.ORM)
			canvasID, pageID, sourceID := id(), id(), id()
			created, err := canvases.Create(ctx, f.user, canvasID, "Prompt reference fixture")
			requireOrchestration(t, err)
			lease, err := canvases.Claim(ctx, f.user, canvasID, canvas.LeaseInput{SessionID: pageID})
			requireOrchestration(t, err)
			initial := canvas.EmptyBatch(id(), created.Revision)
			initial.Access = canvas.Access{SessionID: pageID, Generation: lease.Generation}
			initial.Nodes.Create = []canvas.Node{{ID: sourceID, Type: "image", Name: "参考图", SchemaVersion: 1,
				Size: canvas.Size{Width: 480, Height: 480}, Data: canvas.Data{AssetID: assetID}}}
			_, err = canvases.Save(ctx, f.user, canvasID, initial)
			requireOrchestration(t, err)
			options := MediaOptions{PermissionMode: "manual", Context: &canvas.AgentContext{
				CanvasID: canvasID, SelectedNodeIDs: []string{sourceID},
			}}
			if tc.kind == "image" {
				options.Image = &selection
			} else {
				options.Video = &selection
			}
			run, err := s.Accept(ctx, f.user, Input{RequestID: id(), ModelID: f.model.ID,
				ModelRevision: "chat-v1:1", Text: "按参考创作", MediaOptions: &options})
			requireOrchestration(t, err)
			step := Step{RunID: run.ID, Attempt: 1, MaxAttempts: 1, Kind: "tool", CallID: id(),
				Name: "ogc_create_media", Status: "sending", Outcome: "pending", InputHash: "fixture"}
			requireOrchestration(t, s.DB.ORM.Create(&step).Error)
			var request MediaRequest
			requireOrchestration(t, s.DB.ORM.Transaction(func(tx *gorm.DB) error {
				value, code, e := s.proposeMedia(tx, &run, &step, raw(map[string]any{
					"kind": tc.kind, "prompt": tc.prompt, "referenceNodeIds": []string{sourceID},
				}), nil)
				if code != "" {
					t.Fatal(code)
				}
				if e != nil {
					return e
				}
				request = value.(MediaRequest)
				return nil
			}))
			var op CanvasOperation
			requireOrchestration(t, s.DB.ORM.First(&op, "id=?", *request.CanvasOperationID).Error)
			op.Batch.Access = initial.Access
			saved, err := canvases.Save(ctx, f.user, canvasID, op.Batch)
			requireOrchestration(t, err)
			doc, err := canvases.Get(ctx, f.user, canvasID)
			requireOrchestration(t, err)
			var target canvas.Node
			for _, node := range doc.Nodes {
				if node.ID == *request.CanvasNodeID {
					target = node
				}
			}
			mentions := 0
			for _, part := range target.Data.PromptParts {
				if part.Type == "reference" {
					if part.NodeID != sourceID {
						t.Fatal("incorrect saved binding")
					}
					mentions++
				}
			}
			if mentions != tc.mentions || target.Data.Prompt != tc.want {
				t.Fatal("saved prompt lost reference metadata", target.Data)
			}
			requireOrchestration(t, s.DB.ORM.Transaction(func(tx *gorm.DB) error {
				input, e := canvases.Execution(tx, f.user, canvasID, target.ID, saved.Canvas.Revision, initial.Access)
				if e == nil && (input.Prompt != request.Prompt ||
					len(input.InputAssetIDs) != 1 || input.InputAssetIDs[0] != assetID) {
					t.Fatal("generation input differs from saved references")
				}
				return e
			}))
		})
	}
}
