package agent

import (
	_ "embed"
	"fmt"
	"opengencanvas.local/server/internal/studio"
)

// Reviewed product instructions, frozen into each new run; never a filesystem
// path supplied by the client or an extra grant of tools.
//
//go:embed studio-skills/whitebox-previs/SKILL.md
var studioPrevisInstructions string

func studioExecutionSystem(snap *studioSnapshot) string {
	if snap.PrevisInstructions == "" {
		return studioSystem
	}
	return studioSystem + "\nWhen using cameraPlanJson, the document supplies the camera; omit the otherwise-required generated PerspectiveCamera and camera tracks.\n\n" + snap.PrevisInstructions
}

func prepareStudioCameraPlan(base studio.Document, input string) (studio.Document, error) {
	plan, err := decodeStudioCameraPlan(input, "")
	if err != nil {
		return base, err
	}
	return studio.PrepareCameraPlan(base, plan)
}

const studioCameraPolicy = "subject-framing-v1"

func decodeStudioCameraPlan(input, policy string) (studio.CameraPlan, error) {
	var plan studio.CameraPlan
	if len(input) > 20000 || decodeArgs([]byte(input), &plan) != nil {
		return plan, ErrInvalid
	}
	if policy == studioCameraPolicy && (plan.Framing == "" || plan.SubjectID != "" && plan.SubjectMotion == "") {
		return plan, fmt.Errorf("cameraPlanJson must declare framing (follow/look-at/free), subjectId when bound, and subjectMotion (animated/static) for a subject: %w", ErrInvalid)
	}
	return studio.ResolveCameraPlan(plan)
}
