package httpapitest

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
)

// Extends the real DB/Pi/River/media fixture. Only upstream HTTP is simulated;
// uploads, ownership, CAS, save receipts, continuation jobs and archival are real.
func exerciseAgentContinuations(t *testing.T, ctx context.Context, s *agent.Service, c *canvas.Service, router *gin.Engine, accounts *auth.Service, token, other, chatID string, selection *agent.MediaSelection, png []byte) {
	t.Helper()
	var previous []agent.Run
	if e := s.DB.ORM.Where("user_id = ? AND status IN ('queued','running','waiting_input','waiting_approval','waiting_external')", "media-test-user").Find(&previous).Error; e != nil {
		t.Fatal(e)
	}
	for _, run := range previous {
		if _, e := s.Stop(ctx, run.UserID, run.ID); e != nil {
			t.Fatal(e)
		}
	}
	uid := func(n int) string { return fmt.Sprintf("93f00000-0000-4000-8000-%012d", n) }
	request := func(method, path string, body any, cookie string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewReader(mustJSONBytes(body)))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	upload := func(path, filename string, data []byte, n int) []byte {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		_ = form.WriteField("input", mustJSON(map[string]string{"requestId": uid(n)}))
		part, _ := form.CreateFormFile("file", filename)
		_, _ = part.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", path, &body)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != 201 {
			t.Fatalf("upload %s: %d %s", filename, out.Code, out.Body.String())
		}
		return out.Body.Bytes()
	}
	var image assets.Asset
	_ = json.Unmarshal(upload("/api/v1/agent/images/upload", "product.png", png, 1), &image)
	var file assets.AgentFile
	_ = json.Unmarshal(upload("/api/v1/agent/files/upload", "brief.txt", []byte("验收简报：两张商品场景图，保留原始商品标识。"), 2), &file)
	cid, pageID := uid(3), uid(4)
	if _, e := c.Create(ctx, "media-test-user", cid, "完整流程验收"); e != nil {
		t.Fatal(e)
	}
	lease, e := c.Claim(ctx, "media-test-user", cid, canvas.LeaseInput{SessionID: pageID})
	if e != nil {
		t.Fatal(e)
	}
	access := canvas.Access{SessionID: pageID, Generation: lease.Generation}
	var skill skills.Skill
	for _, candidate := range skills.Catalog() {
		if candidate.ID == "mm-ecommerce-visual-creator" {
			skill = candidate
		}
	}
	if skill.ID == "" {
		t.Fatal("missing ecommerce skill")
	}
	input := agent.Input{RequestID: uid(5), ModelID: chatID, ModelRevision: "chat-v1:1", SkillID: skill.ID, SkillRevision: skill.Revision, Text: "完整验收，根据[image 1]和[file 1]生成两张商品图。", Parts: []agent.PromptPart{{Type: "text", Text: "完整验收，根据"}, {Type: "image", AssetID: image.ID}, {Type: "text", Text: "和"}, {Type: "file", FileID: file.ID}, {Type: "text", Text: "生成两张商品图。"}}, MediaOptions: &agent.MediaOptions{PermissionMode: "manual", Image: selection, Context: &canvas.AgentContext{CanvasID: cid}}}
	run, e := s.Accept(ctx, "media-test-user", input)
	if e != nil {
		t.Fatal(e)
	}
	var stage atomic.Int32
	useAsynchronousMediaSnapshot(t, s, run)
	var sawFrozenContext atomic.Bool
	partialSeen := make(chan struct{})
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		body, _ := io.ReadAll(req.Body)
		if bytes.Contains(body, []byte("验收简报")) && bytes.Contains(body, []byte(skill.Name)) {
			sawFrozenContext.Store(true)
		}
		n := int(stage.Add(1)) - 1
		name := ""
		args := map[string]any{}
		switch n {
		case 0:
			name = "read_skill_file"
		case 1:
			name = "update_todo_list"
			args = map[string]any{"expectedRevision": 0, "reason": "完整流程验收", "changes": []any{map[string]any{"title": "生成并保存商品图", "status": "in_progress", "requiresArtifact": false}}}
		case 2:
			name = "request_user_input"
			args = map[string]any{"questions": []agent.Question{{ID: "ratio", Title: "选择构图", Options: []agent.QuestionOption{{ID: "wide", Label: "横向"}, {ID: "square", Label: "方形"}}, AllowCustom: true}}}
		case 3, 7:
			name = "canvas_get_state"
		case 4, 5:
			name = "generate_media"
			args = map[string]any{"kind": "image", "prompt": fmt.Sprintf("验收商品场景 %d", n-3)}
		case 6:
			rows, err := s.MediaRequests(ctx, run.UserID, run.SessionID)
			if err != nil {
				return nil, err
			}
			ids := []string{}
			for _, r := range rows {
				ids = append(ids, r.ID)
			}
			name = "wait_for_media"
			args = map[string]any{"requestIds": ids}
		case 8:
			doc, err := c.Get(ctx, run.UserID, cid)
			if err != nil {
				return nil, err
			}
			rows, err := s.MediaRequests(ctx, run.UserID, run.SessionID)
			if err != nil {
				return nil, err
			}
			ids := []string{}
			for _, r := range rows {
				ids = append(ids, *r.CanvasNodeID)
			}
			name = "canvas_arrange_nodes"
			args = map[string]any{"revision": doc.Canvas.Revision, "nodeIds": ids, "layout": "horizontal"}
		case 9:
			list, err := s.Todos(ctx, run.UserID, run.SessionID)
			if err != nil {
				return nil, err
			}
			name = "update_todo_list"
			args = map[string]any{"expectedRevision": list.Revision, "reason": "画布结果保存完成", "changes": []any{map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "两张图片已生成并保存到画布"}}}
		}
		calls := []any{map[string]any{"index": 0, "id": fmt.Sprintf("full_%d", n), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}
		if n == 6 {
			list, err := s.Todos(ctx, run.UserID, run.SessionID)
			if err != nil {
				return nil, err
			}
			premature := map[string]any{"expectedRevision": list.Revision, "reason": "验证不能提前完成", "changes": []any{map[string]any{"taskId": list.Items[0].ID, "status": "completed", "summary": "尚未生成"}}}
			calls[0].(map[string]any)["index"] = 1
			calls = append([]any{map[string]any{"index": 0, "id": "premature_completion", "type": "function", "function": map[string]any{"name": "update_todo_list", "arguments": mustJSON(premature)}}}, calls...)
		}
		reader, writer := io.Pipe()
		go func() {
			defer writer.Close()
			emit := func(delta any, finish any) {
				_, _ = fmt.Fprintf(writer, "data: %s\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": finish}}}))
			}
			if name != "" {
				emit(map[string]any{"tool_calls": calls}, nil)
				emit(map[string]any{}, "tool_calls")
			} else {
				emit(map[string]any{"content": "两张图片已保存，"}, nil)
				// A protected prompt prefix may hold the tail of a delta. Wait for
				// visible progress, independently of DB and queue scheduling.
				select {
				case <-partialSeen:
				case <-time.After(4 * time.Second):
				}
				emit(map[string]any{"content": "可以继续编辑。"}, nil)
				emit(map[string]any{}, "stop")
			}
			_, _ = io.WriteString(writer, "data: [DONE]\n\n")
		}()
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: reader}, nil
	})}
	if e := s.Execute(ctx, run.ID); e != nil {
		t.Fatal(e)
	}
	detail, e := s.Run(ctx, run.UserID, run.ID, false)
	if e != nil || detail.Run.Status != "waiting_input" || len(detail.Interactions) != 1 {
		t.Fatalf("durable question: %s %v", mustJSON(detail), e)
	}
	if stage.Load() != 3 || !sawFrozenContext.Load() {
		t.Fatal("skill/file input missing or model advanced past question")
	}
	item := detail.Interactions[0]
	answer := agent.InteractionResponse{RequestID: uid(6), ExpectedRevision: item.Revision, Answers: []agent.Answer{{QuestionID: "ratio", OptionIDs: []string{"wide"}}}}
	path := "/api/v1/agent/interactions/" + item.ID + "/response?canvasId=" + cid
	request("POST", path, answer, "", 401)
	request("POST", path, answer, other, 404)
	bad := answer
	bad.ExpectedRevision = 99
	request("POST", path, bad, token, 409)
	bad = answer
	bad.Answers = []agent.Answer{{QuestionID: "ratio", OptionIDs: []string{"forged"}}}
	request("POST", path, bad, token, 400)
	q := s.Queue
	s.Queue = nil
	request("POST", path, answer, token, 503)
	s.Queue = q
	var pending agent.Interaction
	if e := s.DB.ORM.First(&pending, "id = ?", item.ID).Error; e != nil || pending.Status != "pending" {
		t.Fatal("queue failure committed the answer", e)
	}
	// A wait longer than the queue timeout must still restore this accepted run.
	s.DB.ORM.Model(&agent.Run{}).Where("id = ?", run.ID).Update("created_at", time.Now().Add(-24*time.Hour))
	request("POST", path, answer, token, 200)
	request("POST", path, answer, token, 200)
	bad = answer
	bad.Answers = []agent.Answer{{QuestionID: "ratio", Text: "changed"}}
	request("POST", path, bad, token, 409)
	var resumed agent.Run
	s.DB.ORM.First(&resumed, "id = ?", run.ID)
	if resumed.ExecutionGeneration != 1 || resumed.Status != "queued" {
		t.Fatal("answer did not queue exactly one continuation")
	}
	var answers int64
	s.DB.ORM.Model(&agent.Message{}).Where("run_id = ? AND role = 'toolResult' AND content->>'toolCallId' = 'full_2'", run.ID).Count(&answers)
	if answers != 1 {
		t.Fatal("duplicate answer result")
	}
	if e := q.Start(ctx); e != nil {
		t.Fatal(e)
	}
	// The page owns all writes and simulates refresh-safe receipt ACKs. It also
	// persists generated asset bindings, just like the real canvas task controller.
	waitUntil := func(label string, check func() bool) {
		t.Helper()
		deadline := time.Now().Add(30 * time.Second)
		for time.Now().Before(deadline) {
			if check() {
				return
			}
			time.Sleep(30 * time.Millisecond)
		}
		d, _ := s.Run(ctx, run.UserID, run.ID, false)
		var jobs []struct {
			State  string
			Args   string
			Errors string
		}
		s.DB.ORM.Raw("SELECT state,args::text,errors::text FROM river_job WHERE args->>'runId' = ?", run.ID).Scan(&jobs)
		t.Fatalf("timeout: %s, stage=%d status=%s code=%s reason=%s steps=%s jobs=%s", label, stage.Load(), d.Run.Status, d.Run.ErrorCode, d.Run.WaitKind, mustJSON(d.Steps), mustJSON(jobs))
	}
	applyPage := func() {
		t.Helper()
		ops, err := s.CanvasOperations(ctx, run.UserID, cid, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, op := range ops {
			if op.Status != "pending" {
				continue
			}
			b := op.Batch
			b.Access = access
			for i := range b.Nodes.Create {
				b.Nodes.Create[i].Result = nil
			}
			if _, err = c.Save(ctx, run.UserID, cid, b); err != nil {
				t.Fatal(err)
			}
			if _, err = s.DecideCanvasOperation(ctx, run.UserID, op.ID, "applied", ""); err != nil {
				t.Fatal(err)
			}
		}
	}
	waitUntil("two preparations", func() bool {
		applyPage()
		rows, err := s.MediaRequests(ctx, run.UserID, run.SessionID)
		if err != nil {
			t.Fatal(err)
		}
		d, err := s.Run(ctx, run.UserID, run.ID, false)
		return err == nil && len(rows) == 2 && d.Run.Status == "waiting_approval"
	})
	rows, _ := s.MediaRequests(ctx, run.UserID, run.SessionID)
	for _, r := range rows {
		if r.GenerationTaskID != nil {
			t.Fatal("generation submitted before approval")
		}
	}
	ops, _ := s.CanvasOperations(ctx, run.UserID, cid, "")
	if len(ops) != 2 || ops[0].Batch.BaseRevision+1 != ops[1].Batch.BaseRevision {
		t.Fatal("preparations used one stale revision")
	}
	for _, r := range rows {
		doc, err := c.Get(ctx, run.UserID, cid)
		if err != nil {
			t.Fatal(err)
		}
		in := agent.CanvasSubmission{Revision: r.Revision, CanvasRevision: doc.Canvas.Revision, SessionID: pageID, LeaseGeneration: lease.Generation}
		request("POST", "/api/v1/agent/media/"+r.ID+"/canvas-submit?canvasId="+cid, in, token, 200)
		request("POST", "/api/v1/agent/media/"+r.ID+"/canvas-submit?canvasId="+cid, in, token, 200)
	}
	waitUntil("archival", func() bool {
		rows, _ = s.MediaRequests(ctx, run.UserID, run.SessionID)
		return len(rows) == 2 && rows[0].Generation != nil && rows[1].Generation != nil && rows[0].Generation.Status == "succeeded" && rows[1].Generation.Status == "succeeded"
	})
	time.Sleep(1200 * time.Millisecond)
	waiting, _ := s.Run(ctx, run.UserID, run.ID, false)
	if waiting.Run.Status != "waiting_external" {
		t.Fatal("finished before canvas asset binding saved", waiting.Run.Status)
	}
	doc, _ := c.Get(ctx, run.UserID, cid)
	batch := canvas.EmptyBatch(uid(7), doc.Canvas.Revision)
	batch.Access = access
	for _, r := range rows {
		for _, n := range doc.Nodes {
			if n.ID == *r.CanvasNodeID {
				data := n.Data
				data.AssetID = r.Generation.Result.ID
				batch.Nodes.Update = append(batch.Nodes.Update, canvas.NodeUpdate{ID: n.ID, Changes: canvas.NodeChanges{Data: &data}})
			}
		}
	}
	if _, e := c.Save(ctx, run.UserID, cid, batch); e != nil {
		t.Fatal(e)
	}
	sawPartial := false
	waitUntil("same run completes", func() bool {
		applyPage()
		d, err := s.Run(ctx, run.UserID, run.ID, false)
		if err != nil {
			t.Fatal(err)
		}
		for _, step := range d.Steps {
			if !sawPartial && step.Kind == "model" && step.PreviewText != "" &&
				strings.HasPrefix("两张图片已保存，", step.PreviewText) &&
				step.Outcome == "pending" {
				sawPartial = true
				close(partialSeen)
			}
		}
		detail = d
		return d.Run.Status == "succeeded"
	})
	if !sawPartial || detail.Run.ID != run.ID || detail.Run.ExecutionGeneration < 2 {
		t.Fatalf(
			"streamed/resumed run missing: partial=%v, same run=%v, generation=%d",
			sawPartial,
			detail.Run.ID == run.ID,
			detail.Run.ExecutionGeneration,
		)
	}
	dependencyRejected := false
	for _, step := range detail.Steps {
		if step.CallID == "premature_completion" && step.ErrorCode == "todo_dependency_incomplete" {
			dependencyRejected = true
		}
	}
	if !dependencyRejected {
		t.Fatal("Todo completed before generation receipts")
	}
	list, _ := s.Todos(ctx, run.UserID, run.SessionID)
	if len(list.Items) != 1 || list.Items[0].Status != "completed" {
		t.Fatal("Todo not completed")
	}
	final, _ := c.Get(ctx, run.UserID, cid)
	if len(final.Nodes) != 3 || len(final.Edges) != 2 {
		t.Fatal("upload reference or output missing")
	}
	for _, r := range rows {
		found := false
		for _, n := range final.Nodes {
			if n.ID == *r.CanvasNodeID {
				for _, ref := range final.Nodes {
					if ref.Data.AssetID == image.ID && n.Position.X < ref.Position.X+ref.Size.Width && ref.Position.X < n.Position.X+n.Size.Width && n.Position.Y < ref.Position.Y+ref.Size.Height && ref.Position.Y < n.Position.Y+n.Size.Height {
						t.Fatal("output overlaps its uploaded reference")
					}
				}
				found = n.Data.AssetID == r.Generation.Result.ID && n.Result != nil
			}
		}
		if !found {
			t.Fatal("refresh lost saved generation")
		}
	}
	exerciseSettledMediaTool(t, ctx, s, c, chatID, selection, cid, pageID, lease.Generation)
	testAgentSessionStream(t, ctx, s, router, accounts, token, other, run.SessionID, cid)
}

func testAgentSessionStream(
	t *testing.T,
	ctx context.Context,
	s *agent.Service,
	router *gin.Engine,
	accounts *auth.Service,
	token, other, sid, cid string,
) {
	t.Helper()
	page, e := s.SessionEvents(ctx, "media-test-user", sid, 0, 100)
	if e != nil || len(page.Events) == 0 {
		t.Fatal(e)
	}
	if _, e := s.SessionEvents(ctx, "media-test-other", sid, 0, 100); !errors.Is(e, agent.ErrNotFound) {
		t.Fatal("foreign events exposed", e)
	}
	server := httptest.NewServer(router)
	defer server.Close()
	streamCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(
		streamCtx,
		"GET",
		server.URL+"/api/v1/agent/sessions/"+sid+"/stream?after=0&canvasId="+cid,
		nil,
	)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
	after := page.Events[0].SessionSequence
	req.Header.Set("Last-Event-ID", fmt.Sprint(after))
	res, e := http.DefaultClient.Do(req)
	if e != nil {
		t.Fatal(e)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatal("SSE headers")
	}
	scanner := bufio.NewScanner(res.Body)
	previous := after
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		var event agent.Event
		if e := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &event); e != nil {
			t.Fatal(e)
		}
		if event.SessionSequence <= previous {
			t.Fatal("duplicate or skipped cursor")
		}
		previous = event.SessionSequence
		if strings.Contains(line, "mock-chat-secret") || strings.Contains(line, "reasoning_content") {
			t.Fatal("private stream content")
		}
		break
	}
	if previous == after {
		t.Fatal("stream did not replay")
	}
	cancel()
	_ = res.Body.Close()
	// A live connection must also stop after its login session is revoked.
	_, streamToken, e := accounts.Login(ctx, "media-user@example.test", "Media fixture password 123!")
	if e != nil {
		t.Fatal(e)
	}
	liveCtx, stop := context.WithTimeout(ctx, 5*time.Second)
	defer stop()
	req, _ = http.NewRequestWithContext(
		liveCtx,
		"GET",
		server.URL+"/api/v1/agent/sessions/"+sid+"/stream?after=999999999&canvasId="+cid,
		nil,
	)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: streamToken})
	res, e = http.DefaultClient.Do(req)
	if e != nil {
		t.Fatal(e)
	}
	defer res.Body.Close()
	if e := accounts.Logout(ctx, streamToken); e != nil {
		t.Fatal(e)
	}
	scanner = bufio.NewScanner(res.Body)
	reset, expired := false, false
	for scanner.Scan() {
		if scanner.Text() == "event: reset" {
			reset = true
		}
		if scanner.Text() == "event: auth_expired" {
			expired = true
			break
		}
	}
	if !reset || !expired {
		t.Fatal("cursor reset or session revocation not delivered")
	}
}
