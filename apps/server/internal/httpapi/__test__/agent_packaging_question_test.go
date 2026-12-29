package httpapitest

import (
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
)

func exercisePackagingQuestion(t *testing.T, f *imageAcceptanceHTTP) {
	catalog := imageHarnessJSON[struct{ Skills []skills.Skill }](t, f, "GET", "/api/v1/agent/skills", nil, 200)
	var skill skills.Skill
	for _, s := range catalog.Skills {
		if s.ID == "packaging-workflow" {
			skill = s
		}
	}
	if skill.Revision == "" || len(skill.Styles) != 0 {
		t.Fatal("packaging must be selectable without a composer style picker")
	}
	for i, answer := range []agent.Answer{
		{QuestionID: "packaging_direction", OptionIDs: []string{"rock-strata"}},
		{QuestionID: "packaging_direction", Text: "水彩"},
	} {
		before := f.posts.Load()
		in := f.input(
			[]string{"a6e00000-0000-4000-8100-000000000091", "a6e00000-0000-4000-8100-000000000093"}[i],
			"测试茶叶盒包装风格，请给我几个岩茶方案选",
			nil,
		)
		in.SkillID, in.SkillRevision = skill.ID, skill.Revision
		run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
		path := "/api/v1/agent/runs/" + run.ID
		wait := f.waitRun(t, path, "waiting_input")
		if len(wait.Interactions) != 1 || f.posts.Load() != before {
			t.Fatal("expected question before generation")
		}
		q := wait.Interactions[0]
		response := agent.InteractionResponse{
			RequestID: []string{
				"a6e00000-0000-4000-8100-000000000092",
				"a6e00000-0000-4000-8100-000000000094",
			}[i],
			ExpectedRevision: q.Revision,
			Answers:          []agent.Answer{answer},
		}
		for n := 0; n < 2; n++ {
			f.request(t, "POST", "/api/v1/agent/interactions/"+q.ID+"/response", response, f.token, 200)
		}
		done := f.waitRun(t, path, "succeeded")
		rows := f.media(t, run.SessionID, "")
		if len(rows) != 1 || len(done.Interactions) != 1 || f.posts.Load() != before+1 {
			t.Fatal("answer did not resume the original run exactly once")
		}
		if len(rows[0].InputAssetIDs) != 0 || done.Run.MediaOptions.SkillStyleID != "" ||
			!strings.Contains(rows[0].Prompt, []string{"岩层切面", "水彩"}[i]) {
			t.Fatal("direction should guide the prompt without binding preset images")
		}
	}
	before := f.posts.Load()
	in := f.input("a6e00000-0000-4000-8100-000000000095", "测试香水瓶包装，自行决定视觉方向；请做整套零售包装，要有瓶标、外盒、保护内托和专柜展示。", nil)
	in.SkillID, in.SkillRevision = skill.ID, skill.Revision
	run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
	done := f.waitRun(t, "/api/v1/agent/runs/"+run.ID, "succeeded")
	rows := f.media(t, run.SessionID, "")
	if len(done.Interactions) != 0 || done.Run.MediaOptions.SkillStyleID != "" ||
		len(rows) != 4 || f.posts.Load() != before+4 {
		t.Fatal("full packaging brief should complete its planned views in one run")
	}
	for _, view := range []string{"专柜的主视觉", "瓶标正背及环绕接缝", "外盒各面排版", "内托限位与开启取用"} {
		archived := false
		for _, row := range rows {
			if strings.Contains(row.Prompt, view) && row.Generation != nil && row.Generation.Status == "succeeded" &&
				row.Generation.Result != nil &&
				len(row.InputAssetIDs) == 0 {
				archived = true
			}
		}
		if !archived {
			t.Fatalf("missing archived packaging view %s", view)
		}
	}
}
