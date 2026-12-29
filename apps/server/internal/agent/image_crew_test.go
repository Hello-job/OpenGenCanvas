package agent

import (
	"strings"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestAgentRoleImageCrew(t *testing.T) {
	parent := Run{ID: id(), AgentID: "main", MediaOptions: MediaOptions{Context: &canvas.AgentContext{CanvasID: id()}}}
	for _, rev := range []string{runtimeRevision, imageCrewRuntime} {
		snap := snapshot{OrchestrationVersion: orchestrationVersion, RuntimeRevision: rev}
		crew := rev == imageCrewRuntime
		declared := false
		for _, tool := range executionDefinitions(snap, parent) {
			switch tool.Name {
			case "delegate_image_direction":
				declared = true
			case "submit_image_direction":
				t.Fatal("director can forge delivery")
			case "ogc_create_media", "ogc_create_media_batch":
				if strings.Contains(string(raw(tool.Parameters)), "crewLead") != crew {
					t.Fatal("unscoped lead parameter", tool.Name)
				}
			}
		}
		if declared != crew {
			t.Fatal("crew delegation scope", rev)
		}
	}
	snap := snapshot{OrchestrationVersion: orchestrationVersion, RuntimeRevision: imageCrewMemberRuntime}
	for _, role := range []string{artAgent, cameraAgent} {
		child := Run{AgentID: role, ParentRunID: &parent.ID, RootRunID: parent.ID, MediaOptions: parent.MediaOptions}
		defs := executionDefinitions(snap, child)
		if len(defs) != 1 || defs[0].Name != "submit_image_direction" || runBudgetID(child) != parent.ID {
			t.Fatal("crew member received unrelated capability or budget")
		}
		if len(executionDefinitions(snapshot{OrchestrationVersion: orchestrationVersion}, child)) != 0 {
			t.Fatal("unversioned child authorized")
		}
		for _, args := range []string{
			`{"direction":"ok","artifactId":"forged"}`,
			`{"direction":"ok","crewRunId":"forged"}`,
			`{"direction":" "}`,
		} {
			if _, code, _ := submitImageDirection(nil, child, []byte(args)); code != "invalid_tool_arguments" {
				t.Fatal("forged direction", args)
			}
		}
	}
}

func TestAgentImageCrewShot(t *testing.T) {
	crew := imageCrew{
		"main":      {RunID: "director"},
		artAgent:    {RunID: "art", Content: "indigo"},
		cameraAgent: {RunID: "camera", Content: "wide shot"},
	}
	in := mediaToolInput{Kind: "image", Prompt: "station", CrewLead: cameraAgent}
	lead, code := crew.compose(&in)
	if code != "" || lead == nil || *lead != "camera" || in.Prompt != "station\nwide shot\nindigo" {
		t.Fatal("camera-led single image", lead, code, in.Prompt)
	}
	if _, code := imageCrew(nil).compose(&in); code == "" {
		t.Fatal("ordinary generation accepted a lead")
	}
	in.CrewLead = "unrelated"
	if _, code := crew.compose(&in); code != "image_crew_lead_required" {
		t.Fatal("unknown role")
	}
	in.CrewLead = "main"
	in.Prompt = strings.Repeat("长", 4000)
	if _, code := crew.compose(&in); code == "" {
		t.Fatal("ignored prompt limit")
	}
	delete(crew, cameraAgent)
	if _, code := crew.compose(&in); code != "image_crew_directions_required" {
		t.Fatal("missing delivery")
	}
}
