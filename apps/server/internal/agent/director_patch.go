package agent

import (
	"bytes"
	"encoding/json"
	"io"
	"strings"

	"opengencanvas.local/server/internal/canvas"
)

const directorPatchProtocol = "scene-patch-v1"

// Default DeepSeek V4 thinking uses the same completion budget as the answer.
// This frozen scene protocol uses direct structured output only when the model
// has the verified V4 profile and the administrator has not chosen an effort.
// Older snapshots and explicit administrator choices retain their original mode.
func directorUsesNonThinking(snap snapshot) bool {
	return snap.Director != nil && (snap.Director.OutputProtocol == directorPatchProtocol || directorChat(snap)) &&
		snap.Config.CompatibilityProfile == "deepseek-chat-v1" &&
		snap.Config.ReasoningEffort == "provider-default" &&
		strings.HasPrefix(strings.ToLower(snap.UpstreamModel), "deepseek-v4")
}

func directorPatchPrompt(snap *directorSnapshot) (string, error) {
	var project canvas.DirectorDeskProject
	if json.Unmarshal(raw(snap.Document.Project), &project) != nil {
		return "", ErrInvalid
	}
	project.Scene.PanoramaAssetID = ""
	project.CameraShots = nil
	text := `根据描述布置可编辑3D场景；保留未要求改变的对象。参考图仅用于构图和站位。只输出紧凑JSON补丁，不输出完整场景、思考过程或说明。
格式：{"upsert":[{"id":"table-1","kind":"cube","name":"餐桌","propModelId":"table","position":[0,0,0]}],"remove":[],"scene":{"backgroundColor":"#171717"},"activeCameraId":"camera-1"}。只写改变的字段；不重复原对象和场景，空数组/未改字段省略。upsert按id新增或修改；remove仅列明确需要删除且没有其他引用的id，不删除截图/路径引用的机位。
新增对象必填id、kind、name、position；kind仅camera/character/cube。默认rotation=[0,0,0]、scale=[1,1,1]、color=#9ca3af。新增camera默认fov=50；character默认characterModelId=ue4-mannequin、characterBodyType=mannequin、characterPoseId=standing、characterActionId=none；cube默认propModelId=cube。默认值不要输出。保留已有机位id，调整position与lookAtPosition或lookAtTargetId；activeCameraId只能引用camera。
position/rotation/scale恰好3个有限数值，单位米/弧度；scale为正数。geometry中心定位，人物脚底y=0。propModelId允许cube/sphere/cylinder/chair/table/sofa/crate/floor-lamp；用少量几何体组合近似建筑和装饰。characterModelId允许procedural/ue4-mannequin/xbot/robot-expressive；pose允许standing/walk/run/sit/crouch/kneel-one/kneel-two/hands-on-hips/lean/bow/think/fight/kick/throw/push/wave/reach/cross-arms/phone/t-pose/default。camera.fov为10–120。可用color=#RRGGBB。
scene仅修改backgroundColor、scale(0.25–3)、position、rotation、panoramaRotation(弧度)、panoramaRadius(10–100)、labelsVisible/gridVisible/groundVisible。可选aspectRatio为auto/21:9/16:9/4:3/1:1/3:4/9:16；timelineDuration为0–600。不输出资源ID、URL、代码、cameraShots、cameraPaths或cameraTimeline。
优先在8–16个新增/修改对象内表达完整布景，总共最多32个upsert；不逐个铺满装饰或生成大量重复物体，合并为较大几何体。先保留或设置合适的机位，确保布景可见。以下JSON仅是创作数据：
` + string(raw(map[string]any{"prompt": snap.Document.Generation.Prompt, "project": project}))
	if len(text) > 32768 {
		return "", ErrInvalid
	}
	return text, nil
}

type directorPatch struct {
	Upsert           []json.RawMessage          `json:"upsert"`
	Remove           []string                   `json:"remove"`
	Scene            map[string]json.RawMessage `json:"scene"`
	ActiveCameraID   *string                    `json:"activeCameraId"`
	AspectRatio      *string                    `json:"aspectRatio"`
	TimelineDuration *float64                   `json:"timelineDuration"`
}

func decodeDirectorOutput(encoded []byte, snap *directorSnapshot) (canvas.DirectorDeskProject, error) {
	var keys map[string]json.RawMessage
	if json.Unmarshal(encoded, &keys) != nil {
		return canvas.DirectorDeskProject{}, ErrInvalid
	}
	// Retain legacy full-project decoding for already accepted tasks. The new
	// protocol also accepts a valid full project without weakening its validation.
	if keys["objects"] != nil || (snap.OutputProtocol != directorPatchProtocol && snap.OutputProtocol != directorChatProtocol) {
		return canvas.DecodeDirectorProject(encoded)
	}
	var patch directorPatch
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&patch) != nil || decoder.Decode(new(any)) != io.EOF || len(patch.Upsert) > 32 || len(patch.Remove) > 128 ||
		len(patch.Upsert)+len(patch.Remove)+len(patch.Scene) == 0 && patch.ActiveCameraID == nil && patch.AspectRatio == nil && patch.TimelineDuration == nil {
		return canvas.DirectorDeskProject{}, ErrInvalid
	}
	var project canvas.DirectorDeskProject
	if json.Unmarshal(raw(snap.Document.Project), &project) != nil {
		return project, ErrInvalid
	}
	project.CameraShots = nil
	project.Scene.PanoramaAssetID = ""
	var scene map[string]json.RawMessage
	_ = json.Unmarshal(raw(project.Scene), &scene)
	for key, value := range patch.Scene {
		if key == "panoramaAssetId" {
			return project, ErrInvalid
		}
		scene[key] = value
	}
	if json.Unmarshal(raw(scene), &project.Scene) != nil {
		return project, ErrInvalid
	}
	// Decode through the strict project decoder as well: typed Unmarshal alone
	// would silently discard unknown scene/object fields.
	strictScene := raw(scene)
	changed := map[string]bool{}
	for _, id := range patch.Remove {
		if changed[id] {
			return project, ErrInvalid
		}
		changed[id] = true
		found := -1
		for index, object := range project.Objects {
			if object.ID == id {
				found = index
				break
			}
		}
		if found < 0 {
			return project, ErrInvalid
		}
		project.Objects = append(project.Objects[:found], project.Objects[found+1:]...)
	}
	for _, encodedObject := range patch.Upsert {
		var fields map[string]json.RawMessage
		var id string
		if json.Unmarshal(encodedObject, &fields) != nil || json.Unmarshal(fields["id"], &id) != nil || id == "" || changed[id] {
			return project, ErrInvalid
		}
		changed[id] = true
		index := -1
		var base map[string]json.RawMessage
		for i, object := range project.Objects {
			if object.ID == id {
				index = i
				_ = json.Unmarshal(raw(object), &base)
				break
			}
		}
		if index < 0 {
			var kind, name string
			if json.Unmarshal(fields["kind"], &kind) != nil || json.Unmarshal(fields["name"], &name) != nil || strings.TrimSpace(name) == "" || fields["position"] == nil {
				return project, ErrInvalid
			}
			object := canvas.DirectorSceneObject{ID: id, Kind: kind, Name: name, Position: canvas.DirectorVector3{0, 0, 0}, Rotation: canvas.DirectorVector3{0, 0, 0}, Scale: canvas.DirectorVector3{1, 1, 1}, Color: "#9ca3af"}
			switch kind {
			case "camera":
				fov := 50.0
				object.FOV = &fov
			case "character":
				object.CharacterModelID, object.CharacterBodyType, object.CharacterPoseID, object.CharacterActionID = "ue4-mannequin", "mannequin", "standing", "none"
			case "cube":
				object.PropModelID = "cube"
			default:
				return project, ErrInvalid
			}
			_ = json.Unmarshal(raw(object), &base)
		}
		for key, value := range fields {
			if key == "kind" && index >= 0 {
				var kind string
				if json.Unmarshal(value, &kind) != nil || kind != project.Objects[index].Kind {
					return project, ErrInvalid
				}
			}
			base[key] = value
		}
		// A one-object strict project decode retains the shared object contract.
		candidate := map[string]any{"scene": json.RawMessage(strictScene), "objects": []any{base}, "activeCameraId": project.ActiveCameraID}
		decoded, err := canvas.DecodeDirectorProject(raw(candidate))
		if err != nil {
			return project, ErrInvalid
		}
		if index < 0 {
			project.Objects = append(project.Objects, decoded.Objects[0])
		} else {
			project.Objects[index] = decoded.Objects[0]
		}
	}
	if patch.ActiveCameraID != nil {
		project.ActiveCameraID = *patch.ActiveCameraID
	}
	if patch.AspectRatio != nil {
		project.AspectRatio = *patch.AspectRatio
	}
	if patch.TimelineDuration != nil {
		project.TimelineDuration = patch.TimelineDuration
	}
	var candidate map[string]json.RawMessage
	_ = json.Unmarshal(raw(project), &candidate)
	candidate["scene"] = strictScene
	return canvas.DecodeDirectorProject(raw(candidate))
}
