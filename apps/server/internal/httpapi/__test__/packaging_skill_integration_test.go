package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
)

// The current skill lets the provider formulate the choices at runtime.
func packagingQuestions(kind string) []agent.Question {
	options := func(pairs ...string) []agent.QuestionOption {
		out := make([]agent.QuestionOption, 0, len(pairs)/2)
		for i := 0; i < len(pairs); i += 2 {
			out = append(out, agent.QuestionOption{ID: pairs[i], Label: pairs[i+1]})
		}
		return out
	}
	if kind == "style" {
		return []agent.Question{{ID: "packaging_direction", Title: "风格方向", Options: options(
			"modern-minimal", "现代简约", "heritage", "传统", "organic", "自然", "bold", "大胆", "playful", "活泼",
			"graphic", "图形", "vintage", "复古", "industrial", "工业", "abstract", "抽象")}}
	}
	return []agent.Question{
		{ID: "packaging_type", Title: "包装类型", Options: options("bottle", "瓶装", "box", "盒装")},
		{ID: "packaging_count", Title: "生成数量", Options: options("1", "1 张", "2", "2 张", "3", "3 张", "4", "4 张")},
		{ID: "packaging_images", Title: "图片用途", Multiple: true, Options: options(
			"front",
			"正面主图",
			"angle",
			"45°立体图",
			"back",
			"背面",
			"top",
			"顶部",
			"side",
			"侧面",
			"detail",
			"细节",
			"group",
			"组合",
			"scene",
			"场景",
			"open",
			"开箱",
			"label",
			"标签",
		)},
	}
}

// Simulates only the reasoning provider. Every question, answer, generation,
// queue job, asset and canvas receipt still uses the exported production services.
func packagingFixtureAction(ctx context.Context, s *agent.Service, run agent.Run, stage int) (string, any, error) {
	switch stage {
	case 0:
		return "read_skill_file", map[string]any{"path": "references/packaging-types.md"}, nil
	case 1, 3:
		kind := "basics"
		if stage == 1 {
			kind = "style"
		}
		questions := packagingQuestions(kind)
		return "request_user_input", map[string]any{"questions": questions}, nil
	case 2:
		return "list_available_models", map[string]any{}, nil
	case 4:
		return "ogc_read_canvas", map[string]any{}, nil
	}
	if stage != 5 {
		return "", nil, nil
	}

	detail, err := s.Run(ctx, run.UserID, run.ID, false)
	if err != nil {
		return "", nil, err
	}
	answers := map[string]agent.Answer{}
	for _, interaction := range detail.Interactions {
		for _, answer := range interaction.Answers {
			answers[answer.QuestionID] = answer
		}
	}
	count, err := strconv.Atoi(strings.Join(answers["packaging_count"].OptionIDs, ""))
	if err != nil || count < 1 || count > 4 {
		return "", nil, fmt.Errorf("fixture expected a valid selected count")
	}
	roles := answers["packaging_images"].OptionIDs
	if len(roles) == 0 || len(roles) > count {
		return "", nil, fmt.Errorf("fixture expected compatible selected roles")
	}
	packageType := strings.Join(answers["packaging_type"].OptionIDs, "")
	style := strings.Join(answers["packaging_direction"].OptionIDs, "")
	if style == "" {
		return "", nil, fmt.Errorf("style selection required before design")
	}
	items := []any{}
	roleNames := map[string]string{"front": "正面主图", "angle": "45°立体图"}
	for index := 0; index < count; index++ {
		item := map[string]any{
			"kind": "image",
			"prompt": fmt.Sprintf("风格方向：%s，概念包装：%s，图片用途：%s；保持同一包装身份，序号%d",
				style, packageType, roles[index%len(roles)], index+1),
		}
		// Simulate the real omission: only the first batch item has an explicit label.
		if index == 0 {
			item["name"] = roleNames[roles[index%len(roles)]]
		}
		items = append(items, item)
	}
	if count == 1 {
		return "ogc_create_media", items[0], nil
	}
	return "ogc_create_media_batch", map[string]any{"items": items}, nil
}

func exercisePackagingSelection(t *testing.T, ctx context.Context, s *agent.Service, c *canvas.Service,
	router *gin.Engine, accounts *auth.Service, token, other, modelID string, selection *agent.MediaSelection,
) {
	t.Helper()
	uid := func(n int) string { return fmt.Sprintf("93fa0000-0000-4000-8000-%012d", n) }
	request := func(path string, body any, cookie string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest("POST", path, bytes.NewReader(mustJSONBytes(body)))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s: %d want %d: %s", path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	if _, err := c.Create(ctx, "media-test-user", uid(1), "包装选项验收"); err != nil {
		t.Fatal(err)
	}
	lease, err := c.Claim(ctx, "media-test-user", uid(1), canvas.LeaseInput{SessionID: uid(2)})
	if err != nil {
		t.Fatal(err)
	}
	seed := canvas.EmptyBatch(uid(8), 0)
	seed.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
	seed.Viewport = &canvas.Viewport{X: 20000, Y: -50000, Zoom: .1}
	for index, x := range []float64{1000, 2000} {
		seed.Nodes.Create = append(seed.Nodes.Create, canvas.Node{
			ID: uid(9 + index), Type: "text", SchemaVersion: 1, Name: "已有节点",
			Position: canvas.Point{X: x, Y: 300}, Size: canvas.Size{Width: 480, Height: 270},
			Data: canvas.Data{Text: "保留已有内容与位置"},
		})
	}
	if _, err := c.Save(ctx, "media-test-user", uid(1), seed); err != nil {
		t.Fatal(err)
	}
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Messages []struct {
				Role string `json:"role"`
			} `json:"messages"`
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		stage := 0
		for _, message := range body.Messages {
			if message.Role == "user" {
				stage = 0
			} else if message.Role == "tool" {
				stage++
			}
		}
		var run agent.Run
		if err := s.DB.ORM.Where("request_id = ?", uid(3)).First(&run).Error; err != nil {
			return nil, err
		}
		name, args, err := packagingFixtureAction(ctx, s, run, stage)
		if err != nil {
			return nil, err
		}
		if stage == 6 {
			name, args = "ogc_read_canvas", map[string]any{"scope": "all"}
		}
		if stage == 7 {
			doc, err := c.Get(ctx, "media-test-user", uid(1))
			if err != nil {
				return nil, err
			}
			// The model is planning a layout while the page only pans its viewport.
			pan := canvas.EmptyBatch(uid(6), doc.Canvas.Revision)
			pan.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
			pan.Viewport = &canvas.Viewport{X: 200, Y: 100, Zoom: .8}
			if _, err := c.Save(ctx, "media-test-user", uid(1), pan); err != nil {
				return nil, err
			}
			ids := []string{}
			for _, node := range doc.Nodes {
				if node.Type == "image" {
					ids = append(ids, node.ID)
				}
			}
			name, args = "ogc_arrange_canvas", map[string]any{
				"revision": doc.Canvas.Revision, "nodeIds": ids, "layout": "grid",
			}
		}
		delta, finish := map[string]any{"content": "包装图片已生成并保存。"}, "stop"
		if name != "" {
			delta = map[string]any{"tool_calls": []any{map[string]any{
				"index": 0, "id": fmt.Sprintf("packaging_%d", stage), "type": "function",
				"function": map[string]any{"name": name, "arguments": mustJSON(args)},
			}}}
			finish = "tool_calls"
		}
		bodyText := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n",
			mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta}}}),
			mustJSON(map[string]any{"choices": []any{map[string]any{
				"index": 0, "delta": map[string]any{}, "finish_reason": finish,
			}}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(bodyText))}, nil
	})}
	var selected skills.Skill
	for _, skill := range skills.Catalog() {
		if skill.ID == "packaging-workflow" {
			selected = skill
		}
	}
	input := agent.Input{
		RequestID: uid(3), ModelID: modelID, ModelRevision: "chat-v1:1",
		SkillID: selected.ID, SkillRevision: selected.Revision, Text: "为概念商品制作包装图，先让我选择风格、类型、数量和图片用途。",
		MediaOptions: &agent.MediaOptions{
			PermissionMode: "automatic", Image: selection, Context: &canvas.AgentContext{CanvasID: uid(1)},
		},
	}
	if err := s.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	var run agent.Run
	if err := json.Unmarshal(request("/api/v1/agent/runs", input, token, 202), &run); err != nil {
		t.Fatal(err)
	}
	// UserID is private in the HTTP response; use the authenticated fixture actor.
	run.UserID = "media-test-user"
	styleAnswered, answered, submitted, saved := false, false, false, false
	deadline := time.Now().Add(45 * time.Second)
	for time.Now().Before(deadline) {
		detail, err := s.Run(ctx, run.UserID, run.ID, false)
		if err != nil {
			t.Fatal(err)
		}
		rows, err := s.MediaRequests(ctx, run.UserID, run.SessionID)
		if err != nil {
			t.Fatal(err)
		}
		if detail.Run.Status == "waiting_input" && !answered {
			interaction := detail.Interactions[len(detail.Interactions)-1]
			if len(interaction.Questions) == 1 && interaction.Questions[0].ID == "packaging_direction" {
				if styleAnswered || len(rows) != 0 || len(interaction.Questions[0].Options) != 9 {
					t.Fatal("style choice missing or media created before style selection")
				}
				response := agent.InteractionResponse{
					RequestID: uid(7), ExpectedRevision: interaction.Revision,
					Answers: []agent.Answer{{QuestionID: "packaging_direction", OptionIDs: []string{"modern-minimal"}}},
				}
				path := "/api/v1/agent/interactions/" + interaction.ID + "/response?canvasId=" + uid(1)
				request(path, response, token, 200)
				request(path, response, token, 200)
				styleAnswered = true
				continue
			}
			if !styleAnswered || len(rows) != 0 || len(interaction.Questions) != 3 ||
				len(interaction.Questions[2].Options) != 10 {
				t.Fatal("packaging choices missing or generated before answer")
			}
			response := agent.InteractionResponse{
				RequestID: uid(4), ExpectedRevision: interaction.Revision,
				Answers: []agent.Answer{
					{QuestionID: "packaging_type", OptionIDs: []string{"bottle"}},
					{QuestionID: "packaging_count", OptionIDs: []string{"2"}},
					{QuestionID: "packaging_images", OptionIDs: []string{"front", "angle"}},
				},
			}
			path := "/api/v1/agent/interactions/" + interaction.ID + "/response?canvasId=" + uid(1)
			request(path, response, other, 404)
			invalid := response
			invalid.Answers = append([]agent.Answer{}, response.Answers...)
			invalid.Answers[2].OptionIDs = []string{"unknown"}
			request(path, invalid, token, 400)
			request(path, response, token, 200)
			request(path, response, token, 200)
			answered = true
		}
		ops, err := s.CanvasOperations(ctx, run.UserID, uid(1), "")
		if err != nil {
			t.Fatal(err)
		}
		for _, op := range ops {
			if op.Status != "pending" {
				continue
			}
			if op.Kind == "media_prepare" {
				for _, node := range op.Batch.Nodes.Create {
					if node.Position.X < 2576 || node.Position.X > 3152 || node.Position.Y != 300 {
						t.Fatal("media preparation used the panned viewport or separated the batch", node.Position)
					}
				}
			}
			batch := op.Batch
			batch.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
			if _, err := c.Save(ctx, run.UserID, uid(1), batch); err != nil {
				t.Fatal(err)
			}
			if _, err := s.DecideCanvasOperation(ctx, run.UserID, op.ID, "applied", ""); err != nil {
				t.Fatal(err)
			}
		}
		if len(rows) == 2 && len(ops) == 1 && !submitted {
			doc, _ := c.Get(ctx, run.UserID, uid(1))
			decision := agent.MediaBatchDecision{Approve: true, Canvas: &agent.CanvasSubmission{
				Revision: rows[0].Revision, CanvasRevision: doc.Canvas.Revision,
				SessionID: uid(2), LeaseGeneration: lease.Generation,
			}}
			for _, row := range rows {
				decision.Requests = append(decision.Requests, agent.MediaBatchItem{ID: row.ID, Revision: row.Revision})
			}
			path := "/api/v1/agent/media/" + rows[0].ID + "/batch-decision?canvasId=" + uid(1)
			request(path, decision, token, 200)
			request(path, decision, token, 200)
			submitted = true
		}
		if submitted && !saved && rows[0].Generation != nil && rows[1].Generation != nil &&
			rows[0].Generation.Status == "succeeded" && rows[1].Generation.Status == "succeeded" {
			doc, _ := c.Get(ctx, run.UserID, uid(1))
			batch := canvas.EmptyBatch(uid(5), doc.Canvas.Revision)
			batch.Access = canvas.Access{SessionID: uid(2), Generation: lease.Generation}
			for _, row := range rows {
				for _, node := range doc.Nodes {
					if node.ID == *row.CanvasNodeID {
						data := node.Data
						data.AssetID = row.Generation.Result.ID
						batch.Nodes.Update = append(batch.Nodes.Update,
							canvas.NodeUpdate{ID: node.ID, Changes: canvas.NodeChanges{Data: &data}})
					}
				}
			}
			if _, err := c.Save(ctx, run.UserID, uid(1), batch); err != nil {
				t.Fatal(err)
			}
			saved = true
		}
		if detail.Run.Status == "succeeded" {
			doc, err := c.Get(ctx, run.UserID, uid(1))
			if err != nil {
				t.Fatal(err)
			}
			names := map[string]bool{}
			for _, node := range doc.Nodes {
				names[node.Name] = true
			}
			for _, original := range seed.Nodes.Create {
				for _, node := range doc.Nodes {
					if node.ID == original.ID &&
						(node.Position != original.Position || node.Data.Text != original.Data.Text) {
						t.Fatal("new product placement moved or changed an existing node")
					}
				}
			}
			if !names["正面主图"] || !names["45°立体图"] || names["图片节点"] {
				t.Fatal("generated output names do not match selected image purposes")
			}
			if !styleAnswered || !answered || !submitted || !saved || len(rows) != 2 ||
				!strings.Contains(rows[0].Prompt+rows[1].Prompt, "modern-minimal") ||
				!strings.Contains(rows[0].Prompt+rows[1].Prompt, "front") ||
				!strings.Contains(rows[0].Prompt+rows[1].Prompt, "angle") {
				t.Fatal("selected packaging count and roles not delivered")
			}
			// PackagingImagesOnly excludes drafts. Keep direction and type on the actual paid outputs.
			var artifacts int64
			if err := s.DB.ORM.Model(&agent.Artifact{}).
				Where("run_id = ?", run.ID).
				Count(&artifacts).Error; err != nil ||
				artifacts != 0 {
				t.Fatal("image-only workflow must not save a separate draft", err)
			}
			for _, row := range rows {
				if !strings.Contains(row.Prompt, "modern-minimal") || !strings.Contains(row.Prompt, "bottle") {
					t.Fatal("packaging selection did not reach the model")
				}
			}
			return
		}
		if detail.Run.Status == "failed" || detail.Run.Status == "uncertain" {
			t.Fatalf("packaging flow failed: %s", detail.Run.ErrorCode)
		}
		time.Sleep(30 * time.Millisecond)
	}
	t.Fatal("packaging flow timed out")
}
