package agent

import (
	"errors"
	"testing"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/platform"
)

func TestAgentOrchestrationCreativeImagePair(t *testing.T) {
	f := newOrchestrationFixture(t)
	root := f.root(t, "美术和摄影并行准备画面方案")
	db := f.s.DB.ORM
	cid := id()
	_, err := canvas.New(db).Create(f.ctx, f.user, cid, "制作组并行")
	requireOrchestration(t, err)
	root.MediaOptions.Context = &canvas.AgentContext{CanvasID: cid}
	root.EncryptedSnapshot, err = f.s.Models.SealExecution(root.ID, snapshot{
		RuntimeRevision: imageCrewRuntime, OrchestrationVersion: orchestrationVersion, Config: f.config})
	requireOrchestration(t, err)
	requireOrchestration(t, db.Model(&root).Select("encrypted_snapshot", "media_options").Updates(&root).Error)
	calls := []block{}
	for _, role := range []string{artAgent, cameraAgent} {
		calls = append(calls, block{Type: "toolCall", ID: id(), Name: "delegate_image_direction",
			Arguments: raw(map[string]string{"role": role, "brief": "黄昏，海港，横构图"})})
	}
	a := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: calls}
	requireOrchestration(t, f.s.message(db, root.ID, "assistant", raw(a), a))
	request := rpc{CallID: calls[0].ID, ParallelCallID: calls[1].ID, Name: calls[0].Name, Arguments: calls[0].Arguments}
	_, err = f.s.runtimeTool(f.ctx, root.ID, request)
	if !errors.Is(err, errPaused) {
		t.Fatal(err)
	}
	var children []Run
	requireOrchestration(t, db.Where("parent_run_id=?", root.ID).Find(&children).Error)
	if len(children) != 2 || children[0].AgentID == children[1].AgentID {
		t.Fatal("expected both departments")
	}
	for _, child := range children {
		if !imageCrewChild(child) || runCanvasID(child) != cid {
			t.Fatal("incorrect crew scope")
		}
	}
	_, err = f.s.Stop(f.ctx, f.user, root.ID)
	requireOrchestration(t, err)
}

func TestAgentOrchestrationCreativePairBoundaries(t *testing.T) {
	f := newOrchestrationFixture(t)
	for _, mode := range []string{"pair", "repeated", "foreign", "barrier", "unvalidated", "queueFailure"} {
		t.Run(mode, func(t *testing.T) {
			r := f.root(t, "两个独立短剧任务")
			snap := snapshot{RuntimeRevision: runtimeRevision, OrchestrationVersion: orchestrationVersion,
				Config: f.config, CreativeDelegationVersion: creativeDelegationVersion}
			sealed, err := f.s.Models.SealExecution(r.ID, snap)
			requireOrchestration(t, err)
			db := f.s.DB.ORM
			requireOrchestration(t, db.Model(&r).Update("encrypted_snapshot", sealed).Error)
			script := Artifact{ID: id(), SessionID: r.SessionID, RunID: r.ID, Title: "剧本", Content: "码头"}
			if mode == "foreign" {
				other := f.root(t, "另一个会话")
				script.SessionID, script.RunID = other.SessionID, other.ID
			}
			requireOrchestration(t, db.Create(&script).Error)
			first := block{Type: "toolCall", ID: id(), Name: "delegate_short_drama", Arguments: raw(map[string]string{
				"role": characterAgent, "title": "设计", "brief": "造型"})}
			second := block{Type: "toolCall", ID: id(), Name: first.Name, Arguments: raw(map[string]string{
				"role": storyboardAgent, "title": "分镜", "brief": "景别", "scriptArtifactId": script.ID})}
			if mode == "repeated" {
				second.Arguments = first.Arguments
			}
			a := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{first}}
			if mode == "barrier" {
				a.Content = append(a.Content, block{
					Type: "toolCall", Name: "save_creative_draft", ID: id(),
					Arguments: raw(map[string]string{"title": "先保存", "content": "其他"}),
				})
			}
			a.Content = append(a.Content, second)
			requireOrchestration(t, f.s.message(db, r.ID, "assistant", raw(a), a))
			req := rpc{CallID: first.ID, Name: first.Name, Arguments: first.Arguments, ParallelCallID: second.ID}
			if mode == "unvalidated" {
				req.ParallelCallID = ""
			}
			queue := f.s.Queue
			if mode == "queueFailure" {
				f.s.Queue = nil
			}
			_, err = f.s.runtimeTool(f.ctx, r.ID, req)
			f.s.Queue = queue
			want := 1
			if mode == "queueFailure" {
				if !errors.Is(err, ErrUnavailable) {
					t.Fatal(err)
				}
				want = 0
			} else if !errors.Is(err, errPaused) {
				t.Fatal(err)
			}
			if mode == "pair" {
				want = 2
			}
			var children []Run
			requireOrchestration(t, db.Where("parent_run_id=?", r.ID).Find(&children).Error)
			if len(children) != want {
				t.Fatal("unexpected child count", len(children), want)
			}
			if want == 2 {
				requireOrchestration(t, db.First(&r, "id=?", r.ID).Error)
				if len(r.WaitIDs) != 2 || r.WaitIDs[0] == r.WaitIDs[1] {
					t.Fatal("missing wait ids")
				}
				policy := platform.Defaults()
				policy.Task.AgentRunTimeoutSeconds = 10
				policy.Task.AgentModelCalls = 1
				snap.Policy = &policy
				admitted := make(chan error, 2)
				for _, child := range children {
					remaining, err := remainingExecution(db, child, snap)
					requireOrchestration(t, err)
					if remaining != 5*time.Second {
						t.Fatal("unbounded parallel deadline", remaining)
					}
					go func(c Run) {
						admitted <- db.Transaction(func(tx *gorm.DB) error {
							if err := checkModelBudget(tx, c, snap); err != nil {
								return err
							}
							return tx.Create(&Step{
								RunID: c.ID, Kind: "model", CallID: id(), Name: "model",
								Status: "completed", Outcome: "success", InputHash: id(), Attempt: 1, MaxAttempts: 1,
							}).Error
						})
					}(child)
				}
				ok := 0
				for i := 0; i < 2; i++ {
					if e := <-admitted; e == nil {
						ok++
					} else if e.Error() != "agent_model_limit" {
						t.Fatal(e)
					}
				}
				if ok != 1 {
					t.Fatal("shared last model slot admitted", ok)
				}
			}
			_, err = f.s.Stop(f.ctx, f.user, r.ID)
			requireOrchestration(t, err)
			var activeCount int64
			requireOrchestration(t, db.Model(&Run{}).
				Where("parent_run_id=? AND status<>'cancelled'", r.ID).
				Count(&activeCount).Error)
			if activeCount != 0 {
				t.Fatal("stop left active children")
			}
		})
	}
}
