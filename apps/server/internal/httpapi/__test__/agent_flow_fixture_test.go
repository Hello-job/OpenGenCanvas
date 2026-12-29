package httpapitest

import (
	"context"
	"fmt"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
)

// A deterministic, stateless provider for the browser's four-output journey.
// Continuation reconstructs stage from committed tool messages, as a real model
// receives them. No auth, canvas, persistence or queue behavior is replaced.
func agentFlowFixtureAction(ctx context.Context, s *agent.Service, c *canvas.Service, r agent.Run, stage int) (string, any, error) {
	args := map[string]any{}
	switch stage {
	case 0:
		return "read_skill_file", args, nil
	case 1:
		return "update_todo_list", map[string]any{"expectedRevision": 0, "reason": "按上传简报制作", "changes": []any{map[string]any{"title": "生成并保存四张商品图", "status": "in_progress", "requiresArtifact": false}}}, nil
	case 2:
		return "request_user_input", map[string]any{"questions": []agent.Question{{ID: "composition", Title: "选择商品图构图", Options: []agent.QuestionOption{{ID: "wide", Label: "横向场景"}, {ID: "square", Label: "方形主图"}}, AllowCustom: true}}}, nil
	case 3, 9:
		return "ogc_read_canvas", args, nil
	case 4, 5, 6, 7:
		args = map[string]any{"kind": "image", "prompt": fmt.Sprintf("商品场景图 %d，沿用商品参考图，保持商品身份和统一光线。", stage-3)}
		if r.MediaOptions.ImageModels != nil && len(*r.MediaOptions.ImageModels) > 0 {
			args["modelId"] = (*r.MediaOptions.ImageModels)[0].ID
		}
		return "ogc_create_media", args, nil
	case 8:
		rows, e := s.MediaRequests(ctx, r.UserID, r.SessionID)
		if e != nil {
			return "", nil, e
		}
		ids := []string{}
		for _, row := range rows {
			if row.RunID == r.ID {
				ids = append(ids, row.ID)
			}
		}
		return "wait_for_media", map[string]any{"requestIds": ids}, nil
	case 10:
		doc, e := c.Get(ctx, r.UserID, r.MediaOptions.Context.CanvasID)
		if e != nil {
			return "", nil, e
		}
		rows, e := s.MediaRequests(ctx, r.UserID, r.SessionID)
		if e != nil {
			return "", nil, e
		}
		ids := []string{}
		for _, row := range rows {
			if row.RunID == r.ID && row.CanvasNodeID != nil {
				ids = append(ids, *row.CanvasNodeID)
			}
		}
		return "ogc_arrange_canvas", map[string]any{
			"revision": doc.Canvas.Revision, "nodeIds": ids, "layout": "grid",
		}, nil
	case 11:
		list, e := s.Todos(ctx, r.UserID, r.SessionID)
		if e != nil {
			return "", nil, e
		}
		return "update_todo_list", map[string]any{"expectedRevision": list.Revision, "reason": "生成与画布保存完成", "changes": []any{map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "四张商品图已保存到画布并排列"}}}, nil
	}
	return "", args, nil
}
