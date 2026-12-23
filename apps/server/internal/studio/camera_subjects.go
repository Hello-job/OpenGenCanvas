package studio

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"strings"

	"gorm.io/gorm"
)

// ValidateCameraPlanTargets reads only project-owned assets through the existing
// storage service. Generated builds use ValidateCameraSubjects before archival.
func (s *Service) ValidateCameraPlanTargets(tx *gorm.DB, user, project string, document Document, plan CameraPlan) error {
	var data []byte
	needsBase := strings.HasPrefix(plan.SubjectID, "base/")
	for _, shot := range plan.Shots {
		needsBase = needsBase || strings.HasPrefix(shot.TargetID, "base/")
	}
	for _, track := range plan.ActorTracks {
		needsBase = needsBase || strings.HasPrefix(track.ActorID, "base/")
	}
	if needsBase {
		var asset Asset
		if s.Storage == nil {
			return ErrUnavailable
		}
		if err := tx.Where("id=? AND user_id=? AND project_id=? AND content_type=?", document.BaseAssetID, user, project, "model/gltf-binary").First(&asset).Error; err != nil {
			return lookup(err)
		}
		var err error
		data, err = s.Storage.ReadObject(tx.Statement.Context, asset.StorageProfileID, asset.StorageKey)
		if err != nil {
			return err
		}
	}
	return ValidateCameraSubjects(document, plan, data)
}

// ValidateCameraSubjects checks actual exported nodes, not names in source code.
// Animation evidence means a root/ancestor transform track, not rendered motion
// or occlusion validation. A static wrapper around moving children is rejected.
func ValidateCameraSubjects(document Document, plan CameraPlan, data []byte) error {
	fail := func(id, reason string) error {
		return &BuildError{Diagnostic: fmt.Sprintf("camera subject %q: %s", id, reason)}
	}
	targets := map[string]bool{}
	if plan.SubjectID != "" {
		targets[plan.SubjectID] = plan.SubjectMotion == "animated"
	}
	for _, shot := range plan.Shots {
		if shot.TargetID != "" {
			if _, exists := targets[shot.TargetID]; !exists {
				targets[shot.TargetID] = false
			}
		}
	}
	for _, track := range plan.ActorTracks {
		if _, exists := targets[track.ActorID]; !exists {
			targets[track.ActorID] = false
		}
	}
	movingTracks := map[string]bool{}
	for _, track := range document.ActorTracks {
		for i := 1; i < len(track.Keys); i++ {
			a, b := track.Keys[i-1], track.Keys[i]
			if a.Yaw != b.Yaw || a.Position[0] != b.Position[0] || a.Position[1] != b.Position[1] || a.Position[2] != b.Position[2] {
				movingTracks[track.ActorID] = true
			}
		}
	}
	needsBase := false
	for id := range targets {
		needsBase = needsBase || strings.HasPrefix(id, "base/")
	}
	var glb struct {
		Nodes []struct {
			Extras struct {
				StudioID string `json:"studioId"`
			} `json:"extras"`
			Mesh       *int                       `json:"mesh"`
			Camera     *int                       `json:"camera"`
			Children   []int                      `json:"children"`
			Extensions map[string]json.RawMessage `json:"extensions"`
		} `json:"nodes"`
		Animations []struct {
			Channels []struct {
				Target struct {
					Node *int   `json:"node"`
					Path string `json:"path"`
				} `json:"target"`
			} `json:"channels"`
		} `json:"animations"`
	}
	indices, counts, parents, animated := map[string]int{}, map[string]int{}, map[int]int{}, map[int]bool{}
	if needsBase {
		if _, err := InspectGLB(data); err != nil {
			return fail(plan.SubjectID, "generated/imported GLB could not be inspected")
		}
		end := 20 + int(binary.LittleEndian.Uint32(data[12:16]))
		if json.Unmarshal(data[20:end], &glb) != nil {
			return ErrInvalid
		}
		for i, node := range glb.Nodes {
			if node.Extras.StudioID != "" {
				id := "base/" + node.Extras.StudioID
				indices[id] = i
				counts[id]++
			}
			for _, child := range node.Children {
				parents[child] = i
			}
		}
		for _, clip := range glb.Animations {
			for _, channel := range clip.Channels {
				if channel.Target.Node != nil && (channel.Target.Path == "translation" || channel.Target.Path == "rotation") {
					animated[*channel.Target.Node] = true
				}
			}
		}
	}
	var hasGeometry func(int) bool
	hasGeometry = func(i int) bool {
		node := glb.Nodes[i]
		if node.Mesh != nil {
			return true
		}
		for _, child := range node.Children {
			if hasGeometry(child) {
				return true
			}
		}
		return false
	}
	entities := map[string]Entity{}
	for _, e := range document.Entities {
		entities[e.ID] = e
	}
	for id, needsMotion := range targets {
		if !strings.HasPrefix(id, "base/") {
			entity, ok := entities[id]
			if !ok || entity.Kind == "camera" || entity.Kind == "light" {
				return fail(id, "target must be an existing subject, not a camera/light")
			}
			if needsMotion && !movingTracks[id] {
				return fail(id, "animated subject must bind to its generated GLB motion root (base/<studioId>)")
			}
			continue
		}
		index, ok := indices[id]
		if !ok || counts[id] != 1 {
			return fail(id, "targetId must match one unique exported userData.studioId; correct subjectId/targetId or the source")
		}
		node := glb.Nodes[index]
		if node.Camera != nil || node.Extensions["KHR_lights_punctual"] != nil || !hasGeometry(index) {
			return fail(id, "target must contain model geometry, not a camera/light/empty group")
		}
		if needsMotion {
			moving := movingTracks[id]
			for current := index; ; {
				if animated[current] {
					moving = true
					break
				}
				parent, ok := parents[current]
				if !ok {
					break
				}
				current = parent
			}
			if !moving {
				return fail(id, "no translation/rotation animation on this subject or its ancestors; bind the actual motion root and return its AnimationClip")
			}
		}
	}
	return nil
}
