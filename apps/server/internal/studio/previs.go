package studio

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strings"
)

// CameraPlan compiles into the existing editable document, not a second timeline.
// Coordinates are world-space metres. IDs are supplied by the agent and retained
// on revisions so browser three-way merging can preserve concurrent user edits.
type CameraPlan struct {
	ActorTracks   []ActorTrack `json:"actorTracks,omitempty"`
	Shots         []PrevisShot `json:"shots"`
	SubjectID     string       `json:"subjectId,omitempty"`
	SubjectMotion string       `json:"subjectMotion,omitempty"`
	Framing       string       `json:"framing,omitempty"`
}

type PrevisShot struct {
	ShotSize    string  `json:"shotSize,omitempty"`
	Height      string  `json:"height,omitempty"`
	FollowSpace string  `json:"followSpace,omitempty"`
	Framing     string  `json:"framing,omitempty"`
	Tracking    string  `json:"tracking,omitempty"`
	ID          string  `json:"id"`
	CameraID    string  `json:"cameraId"`
	Name        string  `json:"name"`
	Motion      string  `json:"motion"`
	Position    Vec3    `json:"position"`
	LookAt      Vec3    `json:"lookAt"`
	EndPosition Vec3    `json:"endPosition,omitempty"`
	TargetID    string  `json:"targetId,omitempty"`
	Distance    float64 `json:"distance,omitempty"`
	Angle       float64 `json:"angle,omitempty"`
	Start       float64 `json:"start"`
	Duration    float64 `json:"duration"`
	FOV         float64 `json:"fov,omitempty"`
	Easing      string  `json:"easing,omitempty"`
}

func previsError(index int, reason string) error {
	return fmt.Errorf("camera plan shot %d: %s: %w", index+1, reason, ErrInvalid)
}

// PrepareCameraPlan leaves base untouched, including on failure. Existing shots
// and paths are only replaced by matching IDs; overlapping unrelated edits fail.
func PrepareCameraPlan(base Document, plan CameraPlan) (Document, error) {
	var err error
	plan, err = ResolveCameraPlan(plan)
	if err != nil {
		return base, err
	}
	if len(plan.Shots) == 0 || len(plan.Shots) > 16 {
		return base, fmt.Errorf("camera plan requires 1–16 shots: %w", ErrInvalid)
	}
	data, err := json.Marshal(base)
	var out Document
	if err != nil || json.Unmarshal(data, &out) != nil || Validate(base) != nil {
		return base, ErrInvalid
	}
	if base.BaseAssetID == "" && base.Source == "" && len(base.Entities) == 0 && len(base.Paths) == 0 && len(base.Shots) == 0 {
		out.Duration = .2
	}
	seen := map[string]bool{}
	for i, shot := range plan.Shots {
		pathID, shotID := "previs-path/"+shot.ID, "previs-shot/"+shot.ID
		if !entityID.MatchString(pathID) || !entityID.MatchString(shotID) || shot.ID == "" || seen[shot.ID] ||
			!entityID.MatchString(shot.CameraID) || !nameOK(shot.Name) ||
			!number(shot.Start, 0, 600) || !number(shot.Duration, .2, 600) || shot.Start+shot.Duration > 600 ||
			!vector(shot.Position, false) || !vector(shot.LookAt, false) ||
			shot.FOV != 0 && !number(shot.FOV, 10, 120) {
			return base, previsError(i, "invalid ID, framing or time range")
		}
		seen[shot.ID] = true
		if shot.Easing == "" {
			shot.Easing = "ease-in-out"
		}
		if !slices.Contains([]string{"linear", "ease-in", "ease-out", "ease-in-out"}, shot.Easing) {
			return base, previsError(i, "unsupported easing")
		}
		// Dedicated document cameras avoid duplicate animation on imported cameras
		// and the ambiguity of parent-local transforms in generated GLB hierarchies.
		cameraIndex := slices.IndexFunc(out.Entities, func(e Entity) bool { return e.ID == shot.CameraID })
		if cameraIndex < 0 {
			// A slash denotes a runtime/imported ID. Never shadow one with a new entity.
			for _, c := range shot.CameraID {
				if c == '/' {
					return base, previsError(i, "use an existing root document camera or a new simple camera ID")
				}
			}
			fov := shot.FOV
			if fov == 0 {
				fov = 45
			}
			out.Entities = append(out.Entities, Entity{ID: shot.CameraID, Name: shot.Name, Kind: "camera", Visible: true, Color: "#ffffff", FOV: fov, Roughness: 1,
				Transform: Transform{Position: slices.Clone(shot.Position), Rotation: Vec3{0, 0, 0}, Scale: Vec3{1, 1, 1}}})
		} else {
			camera := &out.Entities[cameraIndex]
			if camera.Kind != "camera" || camera.ParentID != "" {
				return base, previsError(i, "camera must be a root document camera")
			}
			if shot.FOV != 0 && shot.FOV != camera.FOV {
				// Lens changes affect the whole camera, including earlier shots.
				return base, previsError(i, "use a separate camera for a different FOV, or edit its FOV explicitly")
			}
		}
		if !slices.Contains([]string{"", "look-at", "follow"}, shot.Tracking) || shot.Tracking == "follow" && shot.TargetID == "" {
			return base, previsError(i, "follow tracking requires targetId")
		}
		if shot.TargetID != "" {
			target := slices.IndexFunc(out.Entities, func(e Entity) bool { return e.ID == shot.TargetID })
			// Generated objects are resolved against the loaded GLB in the editor.
			imported := strings.HasPrefix(shot.TargetID, "base/") && entityID.MatchString(shot.TargetID) && len(shot.TargetID) > len("base/")
			if target < 0 && !imported || target >= 0 && (out.Entities[target].Kind == "camera" || out.Entities[target].Kind == "light") {
				return base, previsError(i, "targetId must name a document subject or a generated base/<studioId> subject")
			}
		}
		points, err := previsPoints(shot)
		if err != nil {
			return base, previsError(i, err.Error())
		}
		end := shot.Start + shot.Duration
		for _, existing := range out.Shots {
			if existing.ID != shotID && existing.Start < end && shot.Start < existing.End {
				return base, previsError(i, "overlaps an existing shot; explicitly remove it or choose another time range")
			}
		}
		for _, existing := range out.Paths {
			if existing.ID != pathID && existing.CameraID == shot.CameraID && existing.Start < end && shot.Start < existing.Start+existing.Duration {
				return base, previsError(i, "overlaps another path on this camera")
			}
		}
		path := CameraPath{ID: pathID, Name: shot.Name, CameraID: shot.CameraID, Points: points, LookAt: slices.Clone(shot.LookAt), TargetID: shot.TargetID, Tracking: shot.Tracking,
			Start: shot.Start, Duration: shot.Duration, Easing: shot.Easing, ShotSize: shot.ShotSize, Height: shot.Height, FollowSpace: shot.FollowSpace}
		if index := slices.IndexFunc(out.Paths, func(p CameraPath) bool { return p.ID == pathID }); index >= 0 {
			out.Paths[index] = path
		} else {
			out.Paths = append(out.Paths, path)
		}
		cut := Shot{ID: shotID, CameraID: shot.CameraID, Start: shot.Start, End: end}
		if index := slices.IndexFunc(out.Shots, func(s Shot) bool { return s.ID == shotID }); index >= 0 {
			out.Shots[index] = cut
		} else {
			out.Shots = append(out.Shots, cut)
		}
		out.Duration = math.Max(out.Duration, end)
	}
	for _, track := range plan.ActorTracks {
		if index := slices.IndexFunc(out.ActorTracks, func(t ActorTrack) bool { return t.ID == track.ID }); index >= 0 {
			out.ActorTracks[index] = track
		} else {
			out.ActorTracks = append(out.ActorTracks, track)
		}
		for _, key := range track.Keys {
			out.Duration = math.Max(out.Duration, key.Time)
		}
	}
	if err := Validate(out); err != nil {
		return base, err
	}
	return out, nil
}

func previsPoints(s PrevisShot) ([]Vec3, error) {
	fail := func(reason string) ([]Vec3, error) { return nil, fmt.Errorf("%s", reason) }
	dx, dy, dz := s.LookAt[0]-s.Position[0], s.LookAt[1]-s.Position[1], s.LookAt[2]-s.Position[2]
	distance, horizontal := math.Sqrt(dx*dx+dy*dy+dz*dz), math.Hypot(dx, dz)
	if distance < .25 || horizontal < .01 {
		return fail("camera must be at least 0.25m from its lookAt and not vertically aligned with it")
	}
	if !number(s.Distance, -10000, 10000) || !number(s.Angle, -360, 360) {
		return fail("distance/angle must be finite and within bounds")
	}
	if s.Motion != "orbit" && s.Angle != 0 || !slices.Contains([]string{"dolly", "truck", "crane"}, s.Motion) && s.Distance != 0 || s.Motion != "follow" && s.EndPosition != nil {
		return fail("parameters do not match the motion type")
	}
	end := slices.Clone(s.Position)
	switch s.Motion {
	case "hold":
	case "dolly":
		if math.Abs(s.Distance) < .01 || distance-s.Distance < .25 {
			return fail("dolly distance is too small or crosses the focus point; positive pushes in, negative pulls back")
		}
		for axis, value := range []float64{dx, dy, dz} {
			end[axis] += value / distance * s.Distance
		}
	case "truck":
		if math.Abs(s.Distance) < .01 {
			return fail("truck requires nonzero distance")
		}
		end[0] -= dz / horizontal * s.Distance
		end[2] += dx / horizontal * s.Distance
	case "crane":
		if math.Abs(s.Distance) < .01 {
			return fail("crane requires nonzero distance")
		}
		end[1] += s.Distance
	case "orbit":
		if math.Abs(s.Angle) < 1 || horizontal < .25 {
			return fail("orbit requires 1–360 degrees and at least 0.25m horizontal radius")
		}
		// At most 5 degrees per segment keeps centripetal spline interpolation
		// close to the requested arc. A full orbit keeps its closing endpoint.
		segments := int(math.Ceil(math.Abs(s.Angle) / 5))
		points := make([]Vec3, segments+1)
		for i := range points {
			a := s.Angle * math.Pi / 180 * float64(i) / float64(segments)
			points[i] = Vec3{s.LookAt[0] - dx*math.Cos(a) - dz*math.Sin(a), s.Position[1], s.LookAt[2] + dx*math.Sin(a) - dz*math.Cos(a)}
		}
		return points, nil
	case "follow":
		if s.Tracking == "follow" && s.EndPosition == nil {
			s.EndPosition = slices.Clone(s.Position)
		}
		if !vector(s.EndPosition, false) || s.TargetID == "" {
			return fail("follow requires endPosition and a document targetId; it follows a planned rail while aiming at the subject")
		}
		end = slices.Clone(s.EndPosition)
	default:
		return fail("motion must be hold, dolly, orbit, truck, crane or follow")
	}
	// Reject a straight rail that runs through the fixed focus or directly above it.
	// This is geometric validation, not a claim of rendered occlusion checking.
	vx, vy, vz := end[0]-s.Position[0], end[1]-s.Position[1], end[2]-s.Position[2]
	length2 := vx*vx + vy*vy + vz*vz
	t := 0.0
	if length2 > 0 {
		t = math.Max(0, math.Min(1, (dx*vx+dy*vy+dz*vz)/length2))
	}
	horizontalT := 0.0
	if horizontalLength2 := vx*vx + vz*vz; horizontalLength2 > 0 {
		horizontalT = math.Max(0, math.Min(1, (dx*vx+dz*vz)/horizontalLength2))
	}
	if math.Sqrt(math.Pow(dx-t*vx, 2)+math.Pow(dy-t*vy, 2)+math.Pow(dz-t*vz, 2)) < .25 || math.Hypot(dx-horizontalT*vx, dz-horizontalT*vz) < .01 {
		return fail("camera rail intersects the focus or makes its viewing direction singular")
	}
	return []Vec3{slices.Clone(s.Position), end}, nil
}

// ResolveCameraPlan makes the declared framing contract authoritative. Legacy
// plans without a policy retain their original world/local coordinate semantics.
func ResolveCameraPlan(plan CameraPlan) (CameraPlan, error) {
	if !slices.Contains([]string{"", "free", "look-at", "follow"}, plan.Framing) || !slices.Contains([]string{"", "static", "animated"}, plan.SubjectMotion) || plan.SubjectID != "" && !entityID.MatchString(plan.SubjectID) {
		return plan, fmt.Errorf("invalid subject or framing policy: %w", ErrInvalid)
	}
	if (plan.Framing == "follow" || plan.Framing == "look-at" || plan.SubjectMotion != "") && plan.SubjectID == "" {
		return plan, fmt.Errorf("subjectId is required for subject framing/motion: %w", ErrInvalid)
	}
	plan.Shots = slices.Clone(plan.Shots)
	for i := range plan.Shots {
		shot := &plan.Shots[i]
		framing := shot.Framing
		if framing == "" {
			framing = plan.Framing
		}
		if !slices.Contains([]string{"", "free", "look-at", "follow"}, framing) {
			return plan, previsError(i, "unsupported framing policy")
		}
		if framing == "" {
			continue
		}
		if framing == "free" {
			if shot.TargetID != "" || shot.Tracking == "follow" || shot.Motion == "follow" {
				return plan, previsError(i, "free framing cannot declare follow or a bound target")
			}
			continue
		}
		if shot.TargetID == "" {
			shot.TargetID = plan.SubjectID
		}
		if shot.TargetID == "" {
			return plan, previsError(i, "subject framing requires a targetId or plan subjectId")
		}
		if shot.Tracking != "" && shot.Tracking != framing {
			return plan, previsError(i, "tracking conflicts with framing; use a per-shot framing override")
		}
		shot.Tracking = framing
		if framing == "look-at" && shot.Motion == "follow" {
			return plan, previsError(i, "follow motion requires follow framing; use truck/dolly/hold for a world-space rail")
		}
	}
	return plan, nil
}
