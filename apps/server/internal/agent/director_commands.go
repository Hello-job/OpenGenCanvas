package agent

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strings"

	"opengencanvas.local/server/internal/canvas"
)

const directorCommandsProtocol = "director-commands-v1"

const directorCommandsGuide = `Use director_apply with {base_revision,commands}. Copy base_revision from director_read_scene. One batch, 1–50 commands, at most 128 scene objects. ref is an existing object ID or a new unique ASCII ID (1–100 letters/digits/_/-); names are optional for additions. at is [x,y,z] in WORLD METRES, rotation_deg is yaw in degrees, scale is a positive uniform multiplier. Never invent URLs, models or asset IDs.
add_character: ref, name?, at, body? (mannequin/female/broad/muscular/slim/teen/child/chibi), pose? (standing/walk/run/sit/crouch/kneel-one/kneel-two/hands-on-hips/lean/bow/think/fight/kick/throw/push/wave/reach/cross-arms/phone/t-pose), facing? (camera/away/left/right), scale?, color?.
add_prop: ref, name?, asset (cube/sphere/cylinder/chair/table/sofa/crate/floor-lamp), at, rotation_deg?, scale?, color?.
add_camera: ref, name?, look_at? (character/prop ref), shot_size? (close/medium/wide), angle? (eye/high/low/overhead), side? (front/back/left/right), fov?. The compiler positions and aims the camera and makes it active.
update: ref and any applicable fields above; camera semantic fields reposition/reframe the camera. remove: ref. add_group: ref, members (character refs only). set_environment: sky_color. set_duration: seconds (0.2–15).
animate_character: ref, seconds (0.2–15), keyframes (2–32 positions [x,y,z]), action? (none/walk-cycle/run-cycle/crouch-cycle/side-step-left/jump-cycle/wave-cycle).
animate_camera: ref, seconds (0.2–15), keyframes (2–32 positions [x,y,z]), look_at?; creates a native editable camera path and timeline clip, selecting this camera.
capture: ref? (camera ref, default active camera). record: no extra fields. These must be a batch suffix and only when the user explicitly requested screenshots/video; they request LOCAL rendered outputs, not paid generation. The browser saves the scene before rendering, uploading and inserting output nodes. Never claim outputs or canvas saves have completed from preparation alone. Use at most 8 output commands. read: no extra fields; scene inspection only. Empty objects and arbitrary meshes are not supported; never pretend otherwise.`

func directorSceneRevision(project canvas.DirectorDeskProject) string {
	project.CameraShots = nil
	sum := sha256.Sum256(raw(project))
	return "scene_" + hex.EncodeToString(sum[:16])
}

type directorCommand struct {
	Op          string                   `json:"op"`
	Ref         string                   `json:"ref,omitempty"`
	Name        string                   `json:"name,omitempty"`
	At          canvas.DirectorVector3   `json:"at,omitempty"`
	Body        string                   `json:"body,omitempty"`
	Pose        string                   `json:"pose,omitempty"`
	Facing      string                   `json:"facing,omitempty"`
	Asset       string                   `json:"asset,omitempty"`
	Scale       *float64                 `json:"scale,omitempty"`
	Color       string                   `json:"color,omitempty"`
	RotationDeg *float64                 `json:"rotation_deg,omitempty"`
	LookAt      string                   `json:"look_at,omitempty"`
	ShotSize    string                   `json:"shot_size,omitempty"`
	Angle       string                   `json:"angle,omitempty"`
	Side        string                   `json:"side,omitempty"`
	FOV         *float64                 `json:"fov,omitempty"`
	Members     []string                 `json:"members,omitempty"`
	SkyColor    string                   `json:"sky_color,omitempty"`
	Seconds     *float64                 `json:"seconds,omitempty"`
	Keyframes   []canvas.DirectorVector3 `json:"keyframes,omitempty"`
	Action      string                   `json:"action,omitempty"`
}

type directorCommands struct {
	BaseRevision string            `json:"base_revision"`
	Commands     []json.RawMessage `json:"commands"`
}

type directorCommandError struct {
	Code  string
	Index int
}

func (e *directorCommandError) Error() string { return fmt.Sprintf("%s (command %d)", e.Code, e.Index) }

func directorCommandID(ref, suffix string) string {
	sum := sha256.Sum256([]byte(ref + ":" + suffix))
	return "dc-" + hex.EncodeToString(sum[:12])
}

// Compile exclusively against the accepted snapshot. The worker never mutates
// canvas_nodes; the normal browser save transaction applies the validated result.
func compileDirectorCommands(encoded json.RawMessage, snap *directorSnapshot, at string) (*canvas.DirectorDeskNodeDocument, error) {
	var in directorCommands
	if decodeArgs(encoded, &in) != nil || len(in.Commands) < 1 || len(in.Commands) > 50 {
		return nil, &directorCommandError{"invalid_command_count", -1}
	}
	if in.BaseRevision != directorSceneRevision(snap.Document.Project) {
		return nil, &directorCommandError{"revision_conflict", -1}
	}
	var doc canvas.DirectorDeskNodeDocument
	if json.Unmarshal(raw(snap.Document), &doc) != nil {
		return nil, ErrInvalid
	}
	local := *snap
	local.Document = &doc
	outputs := []canvas.DirectorOutput{}
	for index, encodedCommand := range in.Commands {
		var command directorCommand
		var fields map[string]json.RawMessage
		if decodeArgs(encodedCommand, &command) != nil || json.Unmarshal(encodedCommand, &fields) != nil {
			return nil, &directorCommandError{"invalid_arguments", index}
		}
		allowed := map[string]string{
			"add_character": "ref name at body pose facing scale color rotation_deg",
			"add_prop":      "ref name asset at rotation_deg scale color",
			"add_model":     "ref name asset at rotation_deg scale color",
			"add_camera":    "ref name look_at shot_size angle side fov",
			"update":        "ref name at body pose facing scale color rotation_deg asset look_at shot_size angle side fov",
			"remove":        "ref", "add_group": "ref members", "set_environment": "sky_color", "set_duration": "seconds",
			"animate_character": "ref seconds keyframes action", "animate_camera": "ref seconds keyframes look_at",
			"capture": "ref", "record": "", "read": "",
		}
		keys, ok := allowed[command.Op]
		if !ok {
			return nil, &directorCommandError{"unsupported_op", index}
		}
		for key := range fields {
			if key != "op" && !slices.Contains(strings.Fields(keys), key) {
				return nil, &directorCommandError{"invalid_arguments", index}
			}
			if string(fields[key]) == "null" {
				return nil, &directorCommandError{"invalid_arguments", index}
			}
		}
		if command.Op == "capture" || command.Op == "record" {
			if !directorOutputRequested(doc.Generation.Prompt, command.Op) {
				return nil, &directorCommandError{"output_not_requested", index}
			}
			if len(outputs) >= 8 {
				return nil, &directorCommandError{"output_limit", index}
			}
			cameraID := command.Ref
			if cameraID == "" {
				cameraID = doc.Project.ActiveCameraID
			}
			if object := directorObject(&doc.Project, cameraID); object == nil || object.Kind != "camera" {
				return nil, &directorCommandError{"unknown_camera", index}
			}
			kind := "image"
			if command.Op == "record" {
				kind = "video"
			}
			outputs = append(outputs, canvas.DirectorOutput{DocumentUpdatedAt: at, ID: directorOutputID(doc.Generation.RequestID, index), Kind: kind, CameraID: cameraID, Status: "pending"})
			continue
		}
		if len(outputs) > 0 {
			return nil, &directorCommandError{"output_order", index}
		}
		if command.At != nil && !directorCommandVector(command.At) {
			return nil, &directorCommandError{"invalid_position", index}
		}
		for _, position := range command.Keyframes {
			if !directorCommandVector(position) {
				return nil, &directorCommandError{"invalid_position", index}
			}
		}
		if err := applyDirectorCommand(&local, command, at); err != nil {
			return nil, &directorCommandError{"invalid_scene_command", index}
		}
	}
	doc.Generation.Status, doc.Generation.Outputs, doc.UpdatedAt = "applied", outputs, at
	if slices.ContainsFunc(in.Commands, func(command json.RawMessage) bool {
		var c directorCommand
		_ = json.Unmarshal(command, &c)
		return c.Op != "read"
	}) {
		doc.Preview = nil
	}
	triangles, nodes := 0, 0
	for _, object := range doc.Project.Objects {
		if object.Kind == "model" {
			model, ok := snap.Models[object.ModelAssetID]
			if !ok {
				return nil, &directorCommandError{"invalid_model_asset", -1}
			}
			var info struct {
				Triangles int `json:"triangles"`
				Nodes     int `json:"nodes"`
			}
			if json.Unmarshal(model.Asset.Metadata, &info) != nil {
				return nil, ErrInvalid
			}
			triangles += info.Triangles
			nodes += info.Nodes
		}
	}
	if triangles > 600000 || nodes > 10000 {
		return nil, &directorCommandError{"geometry_scene_limit", -1}
	}
	if !canvas.DirectorDocumentOK(&doc) || len(raw(doc)) > 120*1024 {
		return nil, &directorCommandError{"invalid_scene", -1}
	}
	return &doc, nil
}

func directorOutputRequested(prompt, op string) bool {
	words := []string{"截图", "拍照", "抓帧", "screenshot", "snapshot", "capture"}
	if op == "record" {
		words = []string{"录制", "录屏", "导出视频", "动画视频", "record", "video", "成片"}
	}
	prompt = strings.ToLower(prompt)
	for _, word := range words {
		if strings.Contains(prompt, word) && !strings.Contains(prompt, "不要"+word) && !strings.Contains(prompt, "不需要"+word) && !strings.Contains(prompt, "don't "+word) && !strings.Contains(prompt, "do not "+word) {
			return true
		}
	}
	return false
}

func directorCommandVector(v canvas.DirectorVector3) bool {
	if len(v) != 3 {
		return false
	}
	for _, n := range v {
		if math.IsNaN(n) || math.IsInf(n, 0) || math.Abs(n) > 10000 {
			return false
		}
	}
	return true
}

func directorOutputID(request string, index int) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("director-output:%s:%d", request, index)))
	sum[6] = (sum[6] & 15) | 0x50
	sum[8] = (sum[8] & 63) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", sum[:4], sum[4:6], sum[6:8], sum[8:10], sum[10:16])
}

func directorObject(project *canvas.DirectorDeskProject, ref string) *canvas.DirectorSceneObject {
	for i := range project.Objects {
		if project.Objects[i].ID == ref {
			return &project.Objects[i]
		}
	}
	return nil
}

func applyDirectorCommand(snap *directorSnapshot, c directorCommand, at string) error {
	p := &snap.Document.Project
	if c.Op == "read" {
		return nil
	}
	if c.Op == "set_duration" {
		if c.Seconds == nil || *c.Seconds < .2 || *c.Seconds > 15 {
			return ErrInvalid
		}
		p.TimelineDuration = c.Seconds
		return nil
	}
	if c.Op == "set_environment" {
		if c.SkyColor == "" {
			return ErrInvalid
		}
		p.Scene.BackgroundColor = c.SkyColor
		return nil
	}
	if c.Op == "add_group" {
		if c.Ref == "" || len(c.Members) < 1 || len(c.Members) > 32 {
			return ErrInvalid
		}
		seen := map[string]bool{}
		for _, ref := range c.Members {
			o := directorObject(p, ref)
			if o == nil || o.Kind != "character" || seen[ref] {
				return ErrInvalid
			}
			seen[ref], o.CrowdID = true, c.Ref
		}
		return nil
	}
	if c.Op == "animate_character" || c.Op == "animate_camera" {
		return animateDirectorObject(p, c, at)
	}
	o := directorObject(p, c.Ref)
	if c.Op == "remove" {
		if o == nil {
			return ErrInvalid
		}
		p.Objects = slices.DeleteFunc(p.Objects, func(o canvas.DirectorSceneObject) bool { return o.ID == c.Ref })
		return nil
	}
	adding := c.Op != "update"
	if adding {
		if o != nil || c.Ref == "" {
			return ErrInvalid
		}
		kind := map[string]string{"add_character": "character", "add_prop": "cube", "add_camera": "camera", "add_model": "model"}[c.Op]
		if kind == "" {
			return ErrInvalid
		}
		name := c.Name
		if name == "" {
			name = map[string]string{"character": "角色", "cube": "道具", "camera": "机位", "model": "模型"}[kind]
		}
		base := canvas.DirectorSceneObject{ID: c.Ref, Kind: kind, Name: name, Position: canvas.DirectorVector3{0, 0, 0}, Rotation: canvas.DirectorVector3{0, 0, 0}, Scale: canvas.DirectorVector3{1, 1, 1}, Color: "#9ca3af"}
		switch kind {
		case "camera":
			fov := 50.0
			base.FOV = &fov
		case "character":
			base.CharacterModelID, base.CharacterBodyType, base.CharacterPoseID, base.CharacterActionID = "ue4-mannequin", "mannequin", "standing", "none"
		case "cube":
			base.PropModelID = "cube"
		case "model":
			if snap.OutputProtocol != directorGeometryProtocol {
				return ErrInvalid
			}
			base.Color = "#ffffff"
		}
		p.Objects = append(p.Objects, base)
		o = &p.Objects[len(p.Objects)-1]
	} else if o == nil {
		return ErrInvalid
	}
	if c.Name != "" {
		o.Name = c.Name
	}
	if c.At != nil {
		o.Position = c.At
	} else if adding && o.Kind != "camera" {
		return ErrInvalid
	}
	if c.Color != "" {
		o.Color = c.Color
	}
	if c.Scale != nil {
		o.Scale = canvas.DirectorVector3{*c.Scale, *c.Scale, *c.Scale}
	}
	if c.RotationDeg != nil {
		o.Rotation[1] = *c.RotationDeg * math.Pi / 180
	}
	if c.Body != "" || c.Pose != "" || c.Facing != "" {
		if o.Kind != "character" {
			return ErrInvalid
		}
		if c.Body != "" {
			o.CharacterBodyType = c.Body
		}
		if c.Pose != "" {
			o.CharacterPoseID = c.Pose
		}
		if c.Facing != "" {
			yaw, ok := map[string]float64{"camera": 0, "away": math.Pi, "left": -math.Pi / 2, "right": math.Pi / 2}[c.Facing]
			if !ok {
				return ErrInvalid
			}
			o.Rotation[1] = yaw
		}
	}
	if c.Asset != "" {
		if o.Kind == "model" {
			model, ok := snap.Models[c.Asset]
			if !ok || snap.OutputProtocol != directorGeometryProtocol {
				return ErrInvalid
			}
			o.ModelAssetID = model.Asset.ID
			o.ModelProjectID = model.Asset.ProjectID
		} else if o.Kind != "cube" {
			return ErrInvalid
		} else {
			o.PropModelID = c.Asset
		}
	}
	if (c.Op == "add_prop" || c.Op == "add_model") && c.Asset == "" {
		return ErrInvalid
	}
	if c.Op == "add_camera" || c.LookAt != "" || c.ShotSize != "" || c.Angle != "" || c.Side != "" || c.FOV != nil {
		if o.Kind != "camera" {
			return ErrInvalid
		}
		if err := frameDirectorCamera(snap, o, c); err != nil {
			return err
		}
		if adding {
			p.ActiveCameraID = o.ID
		}
	}
	return nil
}

func frameDirectorCamera(snap *directorSnapshot, camera *canvas.DirectorSceneObject, c directorCommand) error {
	p := &snap.Document.Project
	modelSpan := 0.0
	target := canvas.DirectorVector3{0, 1.2, 0}
	if camera.LookAtPosition != nil {
		target = slices.Clone(camera.LookAtPosition)
	}
	ref := c.LookAt
	if ref == "" {
		ref = camera.LookAtTargetID
	}
	if ref != "" {
		o := directorObject(p, ref)
		if o == nil || o.Kind == "camera" {
			return ErrInvalid
		}
		target = slices.Clone(o.Position)
		if o.Kind == "character" {
			target[1] += 1.2
		}
		camera.LookAtTargetID, camera.LookAtPosition = ref, nil
		if o.Kind == "model" {
			var metadata struct {
				Bounds []float64 `json:"bounds"`
			}
			if model, ok := snap.Models[o.ModelAssetID]; ok && json.Unmarshal(model.Asset.Metadata, &metadata) == nil && len(metadata.Bounds) == 6 {
				offset := canvas.DirectorVector3{0, 0, 0}
				for i := 0; i < 3; i++ {
					offset[i] = (metadata.Bounds[i] + metadata.Bounds[i+3]) / 2 * o.Scale[i]
					modelSpan = math.Max(modelSpan, math.Abs(metadata.Bounds[i+3]-metadata.Bounds[i])*o.Scale[i])
				}
				x, y, z := offset[0], offset[1], offset[2]
				cx, sx, cy, sy, cz, sz := math.Cos(o.Rotation[0]), math.Sin(o.Rotation[0]), math.Cos(o.Rotation[1]), math.Sin(o.Rotation[1]), math.Cos(o.Rotation[2]), math.Sin(o.Rotation[2])
				x, y = x*cz-y*sz, x*sz+y*cz
				x, z = x*cy+z*sy, -x*sy+z*cy
				y, z = y*cx-z*sx, y*sx+z*cx
				target = canvas.DirectorVector3{o.Position[0] + x, o.Position[1] + y, o.Position[2] + z}
				camera.LookAtTargetID = ""
				camera.LookAtPosition = slices.Clone(target)
			}
		}
	} else {
		camera.LookAtPosition = target
	}
	if c.Op == "add_camera" || c.ShotSize != "" || c.Angle != "" || c.Side != "" {
		distance := 5.0
		if c.ShotSize != "" {
			var ok bool
			distance, ok = map[string]float64{"close": 2.5, "medium": 5, "wide": 9}[c.ShotSize]
			if !ok {
				return ErrInvalid
			}
		}
		if modelSpan > 0 {
			fov := 50.0
			if camera.FOV != nil {
				fov = *camera.FOV
			}
			if c.FOV != nil {
				fov = *c.FOV
			}
			margin := 1.35
			if c.ShotSize == "close" {
				margin = .7
			} else if c.ShotSize == "medium" {
				margin = 1
			}
			distance = modelSpan / (2 * math.Tan(fov*math.Pi/360)) * margin
		}
		side := c.Side
		if side == "" {
			side = "front"
		}
		offset, ok := map[string]canvas.DirectorVector3{"front": {0, 0, distance}, "back": {0, 0, -distance}, "left": {-distance, 0, 0}, "right": {distance, 0, 0}}[side]
		if !ok {
			return ErrInvalid
		}
		switch c.Angle {
		case "", "eye":
		case "high":
			offset[1] = distance * .7
		case "low":
			offset[1] = -.9
		case "overhead":
			offset = canvas.DirectorVector3{0, distance, .01}
		default:
			return ErrInvalid
		}
		camera.Position = canvas.DirectorVector3{target[0] + offset[0], target[1] + offset[1], target[2] + offset[2]}
	}
	dx, dy, dz := target[0]-camera.Position[0], target[1]-camera.Position[1], target[2]-camera.Position[2]
	length := math.Sqrt(dx*dx + dy*dy + dz*dz)
	if length < .001 {
		return ErrInvalid
	}
	camera.Rotation = canvas.DirectorVector3{math.Asin(dy / length), math.Atan2(-dx, -dz), 0}
	if c.FOV != nil {
		camera.FOV = c.FOV
	}
	return nil
}

func animateDirectorObject(p *canvas.DirectorDeskProject, c directorCommand, at string) error {
	o := directorObject(p, c.Ref)
	if o == nil || c.Seconds == nil || *c.Seconds < .2 || *c.Seconds > 15 || len(c.Keyframes) < 2 || len(c.Keyframes) > 32 {
		return ErrInvalid
	}
	if c.Op == "animate_character" {
		if o.Kind != "character" {
			return ErrInvalid
		}
		m := &canvas.DirectorCharacterMotionPath{Interpolation: "smooth", SpeedMode: "uniform", Duration: c.Seconds}
		for i, position := range c.Keyframes {
			m.Keyframes = append(m.Keyframes, canvas.DirectorCharacterRoutePoint{ID: directorCommandID(c.Ref, fmt.Sprint(i)), Time: float64(i) / float64(len(c.Keyframes)-1), Position: position, Rotation: slices.Clone(o.Rotation), ActionID: c.Action, FacingMode: "path", PointBehavior: "pass", HoldAction: "current"})
		}
		o.MotionPath = m
	} else {
		if o.Kind != "camera" {
			return ErrInvalid
		}
		closed := false
		path := canvas.DirectorCameraPath{ID: directorCommandID(c.Ref, "path"), Name: o.Name + " 运镜", Closed: &closed, Easing: "ease-in-out", CreatedAt: at, LookAtTargetID: c.LookAt}
		if path.LookAtTargetID == "" {
			path.LookAtTargetID = o.LookAtTargetID
			path.LookAtPosition = slices.Clone(o.LookAtPosition)
		}
		for i, position := range c.Keyframes {
			path.Points = append(path.Points, canvas.DirectorCameraPathPoint{ID: directorCommandID(c.Ref, fmt.Sprint(i)), Position: position, InTangent: canvas.DirectorVector3{0, 0, 0}, OutTangent: canvas.DirectorVector3{0, 0, 0}, TangentMode: "smooth", Speed: 1, FOV: *o.FOV})
		}
		p.CameraPaths = slices.DeleteFunc(p.CameraPaths, func(v canvas.DirectorCameraPath) bool { return v.ID == path.ID })
		p.CameraPaths = append(p.CameraPaths, path)
		if p.CameraTimeline == nil {
			p.CameraTimeline = &canvas.DirectorCameraTimeline{Tracks: []canvas.DirectorCameraTimelineTrack{}}
		}
		for i := range p.CameraTimeline.Tracks {
			p.CameraTimeline.Tracks[i].Clips = slices.DeleteFunc(p.CameraTimeline.Tracks[i].Clips, func(v canvas.DirectorCameraTimelineClip) bool { return v.PathID == path.ID })
		}
		track := canvas.DirectorCameraTimelineTrack{ID: directorCommandID(c.Ref, "track"), Name: o.Name, Kind: "camera", Clips: []canvas.DirectorCameraTimelineClip{{ID: directorCommandID(c.Ref, "clip"), PathID: path.ID, Name: path.Name, Duration: *c.Seconds}}}
		p.CameraTimeline.Tracks = slices.DeleteFunc(p.CameraTimeline.Tracks, func(v canvas.DirectorCameraTimelineTrack) bool { return v.ID == track.ID })
		p.CameraTimeline.Tracks = append(p.CameraTimeline.Tracks, track)
		p.ActiveCameraID = c.Ref
	}
	if p.TimelineDuration == nil || *p.TimelineDuration < *c.Seconds {
		p.TimelineDuration = c.Seconds
	}
	return nil
}
