package studio

import (
	"encoding/hex"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strings"
)

var entityID = regexp.MustCompile(`^[A-Za-z0-9_/-]{1,240}$`)
var color = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func ValidID(v string) bool {
	if len(v) != 36 || v[8] != '-' || v[13] != '-' || v[18] != '-' || v[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(v, "-", ""))
	return e == nil
}
func number(v, low, high float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= low && v <= high
}
func vector(v Vec3, scale bool) bool {
	if len(v) != 3 {
		return false
	}
	for _, x := range v {
		if !number(x, -10000, 10000) || scale && !number(x, .001, 1000) {
			return false
		}
	}
	return true
}
func transform(t Transform) bool {
	return vector(t.Position, false) && vector(t.Rotation, false) && vector(t.Scale, true)
}
func nameOK(v string) bool {
	return strings.TrimSpace(v) != "" && len([]rune(v)) <= 128 && !strings.ContainsAny(v, "\x00\r\n")
}
func EmptyDocument() Document {
	return Document{Version: 1, Source: "", AspectRatio: "16:9", Duration: 10, Background: "#202124", EnvironmentIntensity: 1, Entities: []Entity{}, Overrides: []Override{}, Paths: []CameraPath{}, Shots: []Shot{}, OutputIDs: []string{}}
}
func Validate(d Document) error {
	if len(d.AppliedRunIDs) > 256 {
		return ErrInvalid
	}
	applied := map[string]bool{}
	for _, id := range d.AppliedRunIDs {
		if !ValidID(id) || applied[id] {
			return ErrInvalid
		}
		applied[id] = true
	}

	if d.Version != 1 || len(d.Source) > 60000 || d.BaseAssetID != "" && !ValidID(d.BaseAssetID) || !slices.Contains([]string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"}, d.AspectRatio) || !number(d.Duration, .2, 600) || !color.MatchString(d.Background) || !number(d.EnvironmentIntensity, 0, 10) || d.Entities == nil || d.Overrides == nil || d.Paths == nil || d.Shots == nil || d.OutputIDs == nil || len(d.Entities) > 512 || len(d.Overrides) > 5000 || len(d.Paths) > 64 || len(d.Shots) > 128 || len(d.OutputIDs) > 128 {
		return ErrInvalid
	}
	ids := map[string]bool{}
	parents := map[string]string{}
	for _, e := range d.Entities {
		if !entityID.MatchString(e.ID) || ids[e.ID] || !nameOK(e.Name) || !slices.Contains([]string{"box", "sphere", "cylinder", "cone", "plane", "torus", "group", "camera", "light", "model"}, e.Kind) || !transform(e.Transform) || !color.MatchString(e.Color) || !number(e.Metalness, 0, 1) || !number(e.Roughness, 0, 1) || !number(e.Intensity, 0, 100) || e.Kind == "camera" && !number(e.FOV, 10, 120) || e.Kind == "model" && !ValidID(e.AssetID) || e.Kind != "model" && e.AssetID != "" || e.Kind == "light" && !slices.Contains([]string{"point", "directional", "spot"}, e.LightType) {
			return ErrInvalid
		}
		ids[e.ID] = true
		parents[e.ID] = e.ParentID
	}
	for id, parent := range parents {
		seen := map[string]bool{id: true}
		for parent != "" {
			if !ids[parent] || seen[parent] {
				return ErrInvalid
			}
			seen[parent] = true
			parent = parents[parent]
		}
	}
	seen := map[string]bool{}
	for _, e := range d.Overrides {
		if !entityID.MatchString(e.ID) || seen[e.ID] || !nameOK(e.Name) || !transform(e.Transform) || e.Color != "" && !color.MatchString(e.Color) || e.FOV != nil && !number(*e.FOV, 10, 120) {
			return ErrInvalid
		}
		seen[e.ID] = true
	}
	if err := validateChoreography(d); err != nil {
		return err
	}
	seen = map[string]bool{}
	for _, p := range d.Paths {
		if !slices.Contains([]string{"", "full", "medium", "close"}, p.ShotSize) || !slices.Contains([]string{"", "low", "eye", "high"}, p.Height) || !slices.Contains([]string{"", "subject", "world"}, p.FollowSpace) {
			return ErrInvalid
		}
		if !slices.Contains([]string{"", "look-at", "follow"}, p.Tracking) || p.Tracking == "follow" && (p.TargetID == "" || p.TargetID == p.CameraID) {
			return ErrInvalid
		}
		if !entityID.MatchString(p.ID) || seen[p.ID] || !entityID.MatchString(p.CameraID) || !nameOK(p.Name) || len(p.Points) < 2 || len(p.Points) > 128 || !vector(p.LookAt, false) || p.TargetID != "" && !entityID.MatchString(p.TargetID) || !number(p.Start, 0, 600) || !number(p.Duration, .2, 600) || p.Start+p.Duration > d.Duration+.001 || !slices.Contains([]string{"linear", "ease-in", "ease-out", "ease-in-out"}, p.Easing) || !number(p.Roll, -360, 360) {
			return ErrInvalid
		}
		for _, v := range p.Points {
			if !vector(v, false) {
				return ErrInvalid
			}
		}
		seen[p.ID] = true
	}
	seen = map[string]bool{}
	for _, s := range d.Shots {
		if !entityID.MatchString(s.ID) || seen[s.ID] || !entityID.MatchString(s.CameraID) || !number(s.Start, 0, d.Duration) || !number(s.End, s.Start+.01, d.Duration) {
			return ErrInvalid
		}
		seen[s.ID] = true
	}
	for _, id := range d.OutputIDs {
		if !ValidID(id) {
			return ErrInvalid
		}
	}
	if b, e := json.Marshal(d); e != nil || len(b) > 2*1024*1024 {
		return ErrInvalid
	}
	return nil
}
