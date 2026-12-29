package httpapitest

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/imagetools"
)

func verifyCanvasRecipes(
	t *testing.T,
	ctx context.Context,
	cs *canvas.Service,
	input generation.Input,
	access canvas.Access,
	uid func() string,
	request func(string, string, any, string, int) *httptest.ResponseRecorder,
	token string,
	tick func(string),
	get func(string) generation.Task,
	wire *atomic.Value,
) {
	t.Helper()
	const user = "image-operations-user"
	doc, e := cs.Get(ctx, user, input.CanvasID)
	if e != nil {
		t.Fatal(e)
	}
	var target, source canvas.Node
	for _, n := range doc.Nodes {
		if n.ID == input.NodeID {
			target = n
		} else {
			source = n
		}
	}
	r := &imagetools.Recipe{ID: "enhance", Output: &imagetools.Output{Format: "gif", Frames: 4, Delay: 150}}
	target.Data.ImageOperation = nil
	target.Data.Prompt = "recipe verification"
	target.Data.ImageRecipe = r
	sibling := target
	sibling.ID = uid()
	sibling.Result = nil
	editor := canvas.Node{
		ID:            uid(),
		Type:          "image",
		SchemaVersion: 1,
		Name:          "编辑器",
		Size:          canvas.Size{Width: 480, Height: 270},
		Data: canvas.Data{
			ImageEditor: &canvas.ImageEditorDocument{
				Version:    1,
				Width:      560,
				Height:     240,
				Aspect:     "custom",
				Background: "#ffffff",
				Elements: []map[string]any{
					{
						"id":          "image1",
						"type":        "image",
						"assetId":     source.Data.AssetID,
						"x":           float64(0),
						"y":           float64(0),
						"width":       float64(500),
						"height":      float64(240),
						"stroke":      "transparent",
						"strokeWidth": float64(0),
					},
				},
			},
		},
	}
	b := canvas.Batch{
		RequestID:    uid(),
		BaseRevision: doc.Canvas.Revision,
		Access:       access,
		Nodes: canvas.NodeBatch{
			Create: []canvas.Node{sibling, editor},
			Update: []canvas.NodeUpdate{{ID: target.ID, Changes: canvas.NodeChanges{Data: &target.Data}}},
		},
		Edges: canvas.EdgeBatch{
			Create: []canvas.Edge{
				{ID: uid(), Source: source.ID, Target: sibling.ID, SourcePort: "image", TargetPort: "reference-image"},
			},
		},
	}
	saved, e := cs.Save(ctx, user, input.CanvasID, b)
	if e != nil {
		t.Fatal("save private recipe and editor", e)
	}
	input.ImageOperation = nil
	input.ImageRecipe = r
	input.Prompt = r.Mark(target.Data.Prompt)
	input.CanvasRevision = saved.Canvas.Revision
	other := input
	other.NodeID = sibling.ID
	other.RequestID = uid()
	first := generation.CanvasImageBatchInput{RequestID: uid(), Items: []generation.Input{input, other}}
	bad := first
	bad.Items = append([]generation.Input(nil), first.Items...)
	bad.Items[1].Prompt = "changed"
	request("POST", "/api/v1/image-task-batches", bad, token, 409)
	accepted := request("POST", "/api/v1/image-task-batches", first, token, 201)
	var response struct {
		Tasks []generation.Task `json:"tasks"`
	}
	if json.Unmarshal(accepted.Body.Bytes(), &response) != nil || len(response.Tasks) != 2 {
		t.Fatal("missing batch tasks")
	}
	for _, task := range response.Tasks {
		if task.Prompt != input.Prompt {
			t.Fatal("template exposed", task.Prompt)
		}
	}
	first.Items[0].CanvasRevision++
	again := request("POST", "/api/v1/image-task-batches", first, token, 201)
	if !strings.Contains(again.Body.String(), response.Tasks[0].ID) {
		t.Fatal("retry created a different task")
	}
	request("POST", "/api/v1/image-task-batches", bad, token, 409)
	task := response.Tasks[0]
	for i := 0; i < 4 && get(task.ID).Status != "succeeded"; i++ {
		tick(task.ID)
	}
	done := get(task.ID)
	if done.Status != "succeeded" || done.Result == nil || done.Result.ContentType != "image/gif" {
		t.Fatal("GIF archive", done.Status, done.ErrorCode)
	}
	prompt, _ := wire.Load().(string)
	if !strings.Contains(prompt, "sprite sheet") || !strings.Contains(prompt, "基于参考图增强") ||
		strings.Contains(prompt, "[ImageTool:") {
		t.Fatal("provider received wrong private recipe")
	}
	doc, e = cs.Get(ctx, user, input.CanvasID)
	if e != nil {
		t.Fatal(e)
	}
	for _, n := range doc.Nodes {
		if n.ID == editor.ID && (n.Data.ImageEditor == nil || len(n.Data.ImageEditor.Elements) != 1) {
			t.Fatal("editor did not round trip")
		}
	}
	editor.Data.ImageEditor.Elements[0]["assetId"] = uid()
	_, e = cs.Save(
		ctx,
		user,
		input.CanvasID,
		canvas.Batch{
			RequestID:    uid(),
			BaseRevision: doc.Canvas.Revision,
			Access:       access,
			Nodes: canvas.NodeBatch{
				Update: []canvas.NodeUpdate{{ID: editor.ID, Changes: canvas.NodeChanges{Data: &editor.Data}}},
			},
		},
	)
	if e == nil {
		t.Fatal("unauthorized editor asset accepted")
	}
}
