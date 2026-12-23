package studio

import (
	"encoding/json"
	"math"
	"slices"
	"testing"
)

func TestPrevisCameraRails(t *testing.T) {
	for _, motion := range []string{"hold", "dolly", "orbit", "truck", "crane", "follow"} {
		t.Run(motion, func(t *testing.T) {
			base := EmptyDocument()
			shot := PrevisShot{ID: "opening", CameraID: "camera", Name: "Opening", Motion: motion, Position: Vec3{0, 2, 10}, LookAt: Vec3{0, 2, 0}, Duration: 8}
			switch motion {
			case "dolly", "truck", "crane":
				shot.Distance = 3
			case "orbit":
				shot.Angle = 90
			case "follow":
				base.Entities = []Entity{{ID: "subject", Name: "Subject", Kind: "box", Transform: Transform{Position: Vec3{0, 2, 0}, Rotation: Vec3{0, 0, 0}, Scale: Vec3{1, 1, 1}}, Color: "#cccccc", Visible: true}}
				shot.TargetID, shot.EndPosition = "subject", Vec3{3, 2, 10}
			}
			before, _ := json.Marshal(base)
			out, err := PrepareCameraPlan(base, CameraPlan{Shots: []PrevisShot{shot}})
			if err != nil {
				t.Fatal(err)
			}
			after, _ := json.Marshal(base)
			if string(before) != string(after) || len(out.Paths) != 1 || len(out.Shots) != 1 || out.Shots[0].End != 8 || out.Source != base.Source {
				t.Fatal("preparation mutated the base or omitted timeline data")
			}
			if motion != "follow" && out.Duration != 8 {
				t.Fatal("empty scene retained the default ten-second tail")
			}
			points := out.Paths[0].Points
			want := map[string]Vec3{"hold": {0, 2, 10}, "dolly": {0, 2, 7}, "truck": {3, 2, 10}, "crane": {0, 5, 10}, "orbit": {10, 2, 0}, "follow": {3, 2, 10}}[motion]
			for axis, value := range points[len(points)-1] {
				if math.Abs(value-want[axis]) > 1e-8 {
					t.Fatalf("incorrect %s endpoint: %v", motion, points[len(points)-1])
				}
			}
			if motion == "orbit" {
				for _, p := range points {
					if math.Abs(math.Hypot(p[0], p[2])-10) > 1e-8 || p[1] != 2 {
						t.Fatal("orbit changed radius or height")
					}
				}
			}
			shot.Duration = 12
			updated, err := PrepareCameraPlan(out, CameraPlan{Shots: []PrevisShot{shot}})
			if err != nil || len(updated.Entities) != len(out.Entities) || len(updated.Paths) != 1 || updated.Duration != 12 {
				t.Fatalf("stable IDs did not revise the same shot: %v", err)
			}
		})
	}
}

func TestPrevisRejectsBadPlansWithoutPartialEdits(t *testing.T) {
	shot := PrevisShot{ID: "opening", CameraID: "camera", Name: "Opening", Motion: "dolly", Position: Vec3{0, 2, 10}, LookAt: Vec3{0, 2, 0}, Distance: 3, Duration: 8}
	base, err := PrepareCameraPlan(EmptyDocument(), CameraPlan{Shots: []PrevisShot{shot}})
	if err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*PrevisShot){
		func(s *PrevisShot) { s.ID = "overlap" },
		func(s *PrevisShot) { s.Distance = 11 },
		func(s *PrevisShot) { s.Distance = math.NaN() },
		func(s *PrevisShot) { s.Duration = 601 },
		func(s *PrevisShot) { s.Position = Vec3{0, 2, 0} },
		func(s *PrevisShot) { s.TargetID = "missing" },
		func(s *PrevisShot) { s.CameraID = "base/imported-camera" },
		func(s *PrevisShot) { s.FOV = 55 },
		func(s *PrevisShot) { s.Angle = 30 },
		func(s *PrevisShot) { s.Motion = "teleport" },
	} {
		bad := shot
		change(&bad)
		before, _ := json.Marshal(base)
		out, err := PrepareCameraPlan(base, CameraPlan{Shots: []PrevisShot{bad}})
		after, _ := json.Marshal(base)
		returned, _ := json.Marshal(out)
		if err == nil || string(before) != string(after) || string(before) != string(returned) {
			t.Fatalf("bad plan was accepted or partially applied: %+v", bad)
		}
	}
}

func TestPrevisRejectsRailOverFocus(t *testing.T) {
	// Passing above the focus is distant enough but flips the world-up lookAt
	// orientation at mid-shot. Endpoint-only checks would miss it.
	_, err := previsPoints(PrevisShot{Motion: "follow", Position: Vec3{0, 2, 10}, LookAt: Vec3{0, 0, 0}, EndPosition: Vec3{0, 2, -10}, TargetID: "subject"})
	if err == nil {
		t.Fatal("rail through the vertical viewing singularity accepted")
	}
}

func TestPrevisTargetRelativeFollow(t *testing.T) {
	shot := PrevisShot{ID: "chase", CameraID: "chase-camera", Name: "Chase", Motion: "follow", Tracking: "follow", TargetID: "base/actor", Position: Vec3{0, 2, -5}, LookAt: Vec3{0, 1, 0}, Duration: 8}
	doc, err := PrepareCameraPlan(EmptyDocument(), CameraPlan{Shots: []PrevisShot{shot}})
	if err != nil {
		t.Fatal(err)
	}
	path := doc.Paths[0]
	if path.Tracking != "follow" || path.TargetID != "base/actor" || !slices.Equal(path.Points[0], path.Points[1]) {
		t.Fatal("follow lost its relative offsets or generated target")
	}
	for _, tracking := range []string{"teleport", "first-person"} {
		bad := doc
		bad.Paths = append([]CameraPath(nil), doc.Paths...)
		bad.Paths[0].Tracking = tracking
		if Validate(bad) == nil {
			t.Fatal("unknown tracking accepted")
		}
	}
	doc.Paths[0].TargetID = ""
	if Validate(doc) == nil {
		t.Fatal("targetless follow accepted")
	}
}

func TestCameraPlanInheritsSubjectConditions(t *testing.T) {
	plan := CameraPlan{SubjectID: "base/actor", SubjectMotion: "animated", Framing: "follow", Shots: []PrevisShot{{ID: "chase", CameraID: "camera", Name: "Chase", Motion: "follow", Position: Vec3{0, 2, -5}, LookAt: Vec3{0, 1, 0}, Duration: 8}}}
	out, err := PrepareCameraPlan(EmptyDocument(), plan)
	if err != nil {
		t.Fatal(err)
	}
	if out.Paths[0].TargetID != "base/actor" || out.Paths[0].Tracking != "follow" || !slices.Equal(out.Paths[0].Points[0], out.Paths[0].Points[1]) {
		t.Fatal("subject conditions were not compiled into a real follow binding")
	}
	if plan.Shots[0].TargetID != "" {
		t.Fatal("input plan mutated")
	}
	plan.Shots[0].Framing = "free"
	if _, err := PrepareCameraPlan(EmptyDocument(), plan); err == nil {
		t.Fatal("free camera accepted follow motion")
	}
	plan.Shots[0].Motion = "hold"
	out, err = PrepareCameraPlan(EmptyDocument(), plan)
	if err != nil || out.Paths[0].TargetID != "" {
		t.Fatalf("explicit cutaway did not stay free: %v", err)
	}
}
