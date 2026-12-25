package canvas

import (
	"gorm.io/gorm"
	"math"
	"regexp"
	"slices"
	"strings"
	"time"
)

var directorID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}$`)
var directorColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func directorModels(n Node) []DirectorSceneObject {
	models := []DirectorSceneObject{}
	if n.Data.Director != nil {
		for _, object := range n.Data.Director.Project.Objects {
			if object.Kind == "model" {
				models = append(models, object)
			}
		}
	}
	return models
}

func directorVector(v DirectorVector3, scale bool) bool {
	if len(v) != 3 {
		return false
	}
	for _, n := range v {
		if !finite(n, 10000) || (scale && (n < .01 || n > 100)) {
			return false
		}
	}
	return true
}
func directorEnum(v string, choices ...string) bool { return slices.Contains(choices, v) }
func directorOptionalEnum(v string, choices ...string) bool {
	return v == "" || directorEnum(v, choices...)
}
func directorTime(v string) bool { _, e := time.Parse(time.RFC3339Nano, v); return e == nil }
func directorNumber(v *float64) float64 {
	if v == nil {
		return 0
	}
	return *v
}
func directorFramingOK(o DirectorSceneObject) bool {
	f := o.Framing
	if f == nil {
		return true
	}
	return o.Kind == "camera" && f.CenterX != nil && f.CenterY != nil &&
		*f.CenterX >= 0 && *f.CenterX <= 1 && *f.CenterY >= 0 && *f.CenterY <= 1 &&
		f.Scale > 0 && f.Scale <= 1 && (f.Aspect == nil || (*f.Aspect > 0 && finite(*f.Aspect, math.MaxFloat64)))
}

func directorAction(v string) bool {
	return directorOptionalEnum(v, "none", "walk-cycle", "run-cycle", "crouch-cycle", "side-step-left", "jump-cycle", "wave-cycle")
}
func DirectorDocumentOK(d *DirectorDeskNodeDocument) bool {
	if d == nil || d.SchemaVersion != 1 || !directorTime(d.UpdatedAt) {
		return false
	}
	if g := d.Generation; g != nil {
		if len(g.Outputs) > 8 || (g.Status == "pending" && len(g.Outputs) > 0) {
			return false
		}
		outputIDs := map[string]bool{}
		for _, output := range g.Outputs {
			if !directorTime(output.DocumentUpdatedAt) || !validID(output.ID) || outputIDs[output.ID] || !directorEnum(output.Kind, "image", "video") || !directorID.MatchString(output.CameraID) || !directorEnum(output.Status, "pending", "applied", "dismissed") {
				return false
			}
			outputIDs[output.ID] = true
		}
		if g.ConversationID != "" && !validID(g.ConversationID) {
			return false
		}
		if !directorTime(g.DocumentUpdatedAt) || !validID(g.RequestID) || !validID(g.ModelID) || len(g.ModelRevision) == 0 || len(g.ModelRevision) > 100 || strings.TrimSpace(g.Prompt) == "" || !scriptTextOK(g.Prompt, 8000) || !directorEnum(g.Status, "pending", "applied", "dismissed") {
			return false
		}
	}
	p := d.Project
	if !directorSceneSettingsOK(p.Scene) {
		return false
	}
	if p.Objects == nil || len(p.Objects) > 128 || len(p.CameraPaths) > 32 || len(p.CameraShots) > 128 || !finite(directorNumber(p.TimelineDuration), 600) || directorNumber(p.TimelineDuration) < 0 || !directorOptionalEnum(p.AspectRatio, "auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16") {
		return false
	}
	if p.TimelineFPS != nil && !slices.Contains([]int{24, 25, 30, 60, 120}, *p.TimelineFPS) {
		return false
	}
	objects := map[string]string{}
	for _, o := range p.Objects {
		if !directorID.MatchString(o.ID) || objects[o.ID] != "" || !nameOK(o.Name) || !directorEnum(o.Kind, "camera", "character", "cube", "model") || !directorVector(o.Position, false) || !directorVector(o.Rotation, false) || !directorVector(o.Scale, true) || (o.Color != "" && !directorColor.MatchString(o.Color)) || (o.CrowdID != "" && !directorID.MatchString(o.CrowdID)) {
			return false
		}
		if !directorModelReferenceOK(o) || !validPropertyTracks(o) {
			return false
		}
		objects[o.ID] = o.Kind
		if o.Kind == "camera" && (!finite(directorNumber(o.FOV), 120) || directorNumber(o.FOV) < 10) {
			return false
		}
		if !directorFramingOK(o) || (o.LookAtPosition != nil && !directorVector(o.LookAtPosition, false)) {
			return false
		}
		if !directorOptionalEnum(o.CharacterModelID, "procedural", "ue4-mannequin", "xbot", "robot-expressive") ||
			!directorOptionalEnum(o.CharacterBodyType,
				"mannequin", "female", "broad", "muscular", "slim", "teen", "child", "chibi") ||
			!directorOptionalEnum(o.CharacterPoseID,
				"default", "standing", "t-pose", "walk", "run", "sit", "crouch", "kneel-one", "kneel-two",
				"hands-on-hips", "lean", "bow", "think", "fight", "kick", "throw", "push", "wave", "reach",
				"cross-arms", "phone") ||
			!directorAction(o.CharacterActionID) || !directorPropOK(o) {
			return false
		}
		if len(o.CharacterPoseControls) > 64 {
			return false
		}
		for k, v := range o.CharacterPoseControls {
			if !directorID.MatchString(k) || !finite(v, 1000) {
				return false
			}
		}
		if o.MotionPath != nil {
			m := o.MotionPath
			start, duration := directorNumber(m.Start), directorNumber(m.Duration)
			if o.Kind != "character" || !directorEnum(m.Interpolation, "linear", "smooth") || !directorEnum(m.SpeedMode, "uniform", "soft", "custom") || !finite(start, 600) || start < 0 || !finite(duration, 600) || duration < 0 || start+duration > 600 || len(m.Keyframes) > 128 || len(m.Keyframes) == 0 {
				return false
			}
			ids := map[string]bool{}
			previous := -1.0
			for _, k := range m.Keyframes {
				if !directorID.MatchString(k.ID) || ids[k.ID] || !finite(k.Time, 1) || k.Time < 0 || k.Time < previous || !directorVector(k.Position, false) || !directorVector(k.Rotation, false) || !directorAction(k.ActionID) || !directorAction(k.HoldActionID) || !directorEnum(k.FacingMode, "path", "manual") || !directorEnum(k.PointBehavior, "pass", "hold") || !directorEnum(k.HoldAction, "stand", "current", "custom") || !finite(k.HoldSeconds, 60) || k.HoldSeconds < 0 {
					return false
				}
				ids[k.ID] = true
				previous = k.Time
			}
		}
	}
	validTarget := func(id string) bool { return id == "" || (objects[id] != "" && objects[id] != "camera") }
	if p.ActiveCameraID != "" && objects[p.ActiveCameraID] != "camera" {
		return false
	}
	for _, o := range p.Objects {
		if !validTarget(o.LookAtTargetID) {
			return false
		}
	}
	paths := map[string]bool{}
	for _, path := range p.CameraPaths {
		if path.Closed == nil || !directorID.MatchString(path.ID) || paths[path.ID] || !nameOK(path.Name) || len(path.Points) < 2 || len(path.Points) > 128 || !directorEnum(path.Easing, "linear", "ease-in", "ease-out", "ease-in-out") || !validTarget(path.LookAtTargetID) || !directorTime(path.CreatedAt) || (path.LookAtPosition != nil && !directorVector(path.LookAtPosition, false)) {
			return false
		}
		paths[path.ID] = true
		ids := map[string]bool{}
		for _, k := range path.Points {
			if !directorID.MatchString(k.ID) || ids[k.ID] || !directorVector(k.Position, false) || !directorVector(k.InTangent, false) || !directorVector(k.OutTangent, false) || !directorEnum(k.TangentMode, "smooth", "corner") || !finite(k.Speed, 10) || k.Speed < .01 || !finite(k.Roll, 360) || !finite(k.FOV, 120) || k.FOV < 10 || !finite(directorNumber(k.TimeK), 1) || directorNumber(k.TimeK) < 0 {
				return false
			}
			ids[k.ID] = true
		}
	}
	if p.CameraTimeline != nil {
		if p.CameraTimeline.Tracks == nil || len(p.CameraTimeline.Tracks) > 16 {
			return false
		}
		tracks := map[string]bool{}
		clips := map[string]bool{}
		for _, track := range p.CameraTimeline.Tracks {
			if !directorID.MatchString(track.ID) || tracks[track.ID] || !nameOK(track.Name) || track.Kind != "camera" || track.Clips == nil || len(track.Clips) > 128 {
				return false
			}
			tracks[track.ID] = true
			for _, clip := range track.Clips {
				if !directorID.MatchString(clip.ID) || clips[clip.ID] || !paths[clip.PathID] || !nameOK(clip.Name) || !finite(clip.Start, 600) || clip.Start < 0 || !finite(clip.Duration, 600) || clip.Duration < .2 || clip.Start+clip.Duration > 600 {
					return false
				}
				clips[clip.ID] = true
			}
		}
	}
	shots := map[string]bool{}
	for _, shot := range p.CameraShots {
		if !directorID.MatchString(shot.ID) || shots[shot.ID] || !directorID.MatchString(shot.CameraID) || !nameOK(shot.Name) || !validID(shot.AssetID) || !directorTime(shot.CreatedAt) {
			return false
		}
		shots[shot.ID] = true
	}
	return d.Preview == nil || validID(d.Preview.AssetID)
}
func directorDataOK(n Node) bool {
	if n.Type != "director" {
		return n.Data.Director == nil
	}
	return n.Data.Text == "" && scriptTextOK(n.Data.Prompt, 8000) && n.Data.Generation == nil && n.Data.Audio == nil && n.Data.LayerComposition == nil && n.Data.ImageOperation == nil && n.Data.Repaint == nil && n.Data.AssetID == "" && n.Data.OutputSelection == nil && n.TaskID == "" && DirectorDocumentOK(n.Data.Director)
}

// Export uses the same canvas row lock, revision and lease boundary as saves and generation.
func (s *Service) AuthorizeDirectorExport(tx *gorm.DB, user, id, nodeID string, revision int64, access Access, updatedAt string) error {
	row, e := lockCanvas(tx, user, id, true)
	if e != nil {
		return e
	}
	if e = checkAccess(tx, user, id, access); e != nil {
		return e
	}
	if row.Revision != revision {
		return ErrConflict
	}
	nodes, _, e := readGraph(tx, id)
	if e != nil {
		return e
	}
	n, ok := nodes[nodeID]
	if !ok {
		return ErrNotFound
	}
	if n.Type != "director" || n.Data.Director == nil {
		return ErrInvalid
	}
	if n.Data.Director.UpdatedAt != updatedAt {
		return ErrConflict
	}
	return nil
}
