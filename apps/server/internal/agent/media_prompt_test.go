package agent

import (
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestMediaPromptBindsActualReferencesForImageAndVideo(t *testing.T) {
	refs := []canvas.Node{
		{ID: id(), Type: "image", Data: canvas.Data{AssetID: id()}},
		{ID: id(), Type: "image", Data: canvas.Data{AssetID: id()}},
	}
	prompt, parts := boundMediaPrompt("使用 Image 1 主体和图2 配色，再看 [image 1]，Image 9 未绑定", refs)
	if prompt != "使用 [image 1] 主体和[image 2] 配色，再看 [image 1]，Image 9 未绑定" {
		t.Fatal(prompt)
	}
	for _, kind := range []string{"image", "video"} {
		for _, update := range []bool{false, true} {
			var target *canvas.Node
			nodeID := id()
			if update {
				target = &canvas.Node{ID: nodeID, Type: kind}
			}
			batch := canvas.EmptyBatch(id(), 0)
			prepareMediaNode(&batch, canvas.Document{}, target, nodeID, mediaToolInput{Kind: kind},
				MediaRequest{Prompt: prompt}, nil, parts)
			var data canvas.Data
			if update {
				data = *batch.Nodes.Update[0].Changes.Data
			} else {
				data = batch.Nodes.Create[0].Data
			}
			if data.Prompt != prompt || len(data.PromptParts) != len(parts) {
				t.Fatal("lost structured references", kind, update)
			}
		}
	}
	prompt, parts = boundMediaPrompt("生成场景\n保留下一行", refs)
	if prompt != "[image 1] [image 2] 生成场景\n保留下一行" || len(parts) != 5 || parts[3].Text != " " {
		t.Fatal(prompt, parts)
	}
	prompt, parts = boundMediaPrompt("Image 1 是未绑定的示例编号", nil)
	if prompt != "Image 1 是未绑定的示例编号" || parts != nil {
		t.Fatal("invented a binding")
	}
}
