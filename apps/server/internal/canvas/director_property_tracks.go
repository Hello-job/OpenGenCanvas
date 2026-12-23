package canvas

func validPropertyTracks(object DirectorSceneObject) bool {
	for channel, keys := range object.Animation {
		if len(keys) == 0 || len(keys) > 128 {
			return false
		}
		previous := -1.0
		for _, k := range keys {
			if k.Time == nil || k.Value == nil || !finite(*k.Time, 600) || *k.Time < 0 || *k.Time <= previous ||
				!validPropertyValue(channel, object.Kind, *k.Value) {
				return false
			}
			previous = *k.Time
		}
	}
	return true
}

func validPropertyValue(channel, kind string, value float64) bool {
	switch channel {
	case "positionX", "positionY", "positionZ", "rotationX", "rotationY", "rotationZ":
		return finite(value, 10000)
	case "scaleX", "scaleY", "scaleZ":
		return value >= .01 && value <= 100
	case "fov":
		return kind == "camera" && value >= 10 && value <= 120
	default:
		return false
	}
}

func directorModelReferenceOK(o DirectorSceneObject) bool {
	if o.Kind != "model" {
		return o.ModelAssetID == "" && o.ModelProjectID == ""
	}
	return validID(o.ModelAssetID) && validID(o.ModelProjectID) && o.PropModelID == "" && o.CharacterModelID == ""
}

func directorSceneSettingsOK(s DirectorSceneSettings) bool {
	return s.LabelsVisible != nil && s.GridVisible != nil && s.GroundVisible != nil &&
		finite(s.Scale, 3) && s.Scale >= .25 && directorVector(s.Position, false) &&
		directorVector(s.Rotation, false) && directorColor.MatchString(s.BackgroundColor) &&
		finite(s.PanoramaRotation, 7) && finite(s.PanoramaRadius, 100) && s.PanoramaRadius >= 10 &&
		(s.PanoramaAssetID == "" || validID(s.PanoramaAssetID))
}
