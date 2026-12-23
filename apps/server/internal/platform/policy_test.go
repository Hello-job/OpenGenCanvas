package platform

import "testing"

func TestPolicyValidation(t *testing.T) {
	if e := Validate(Defaults()); e != nil {
		t.Fatal(e)
	}
	for _, change := range []func(*Policy){
		func(p *Policy) { p.Resource.UploadImageMB = 31 },
		func(p *Policy) { p.Resource.GeneratedVideoMB = 257 },
		func(p *Policy) { p.Resource.StoredFileMB = -1 },
		func(p *Policy) { p.Task.ImageWorkers = 0 },
		func(p *Policy) { p.Task.AgentRunTimeoutSeconds = 10; p.Task.AgentStepTimeoutSeconds = 11 },
		func(p *Policy) { p.Task.AgentOutputTokens = 131073 },
		func(p *Policy) { p.Task.StudioOutputTokens = 255 },
		func(p *Policy) { p.Task.StudioOutputTokens = 131073 },
		func(p *Policy) { p.Request.CanvasSavePerMinute = 0 },
		func(p *Policy) { p.Request.CircuitFailures = -1 },
	} {
		p := Defaults()
		change(&p)
		if Validate(p) == nil {
			t.Fatal("invalid resource/runtime policy accepted")
		}
	}
}
