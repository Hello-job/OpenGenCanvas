package studio

// Tracks use absolute scene seconds and parent-local metres, matching entity
// transforms. One track owns each actor root; skeletal clips remain independent.
func validateChoreography(d Document) error {
	if len(d.ActorTracks) > 64 {
		return ErrInvalid
	}
	ids, actors := map[string]bool{}, map[string]bool{}
	for _, track := range d.ActorTracks {
		if !entityID.MatchString(track.ID) || ids[track.ID] || !entityID.MatchString(track.ActorID) || actors[track.ActorID] || !nameOK(track.Name) || len(track.Keys) < 2 || len(track.Keys) > 128 {
			return ErrInvalid
		}
		ids[track.ID], actors[track.ActorID] = true, true
		for _, entity := range d.Entities {
			if entity.ID == track.ActorID && (entity.Kind == "camera" || entity.Kind == "light") {
				return ErrInvalid
			}
		}
		for i, key := range track.Keys {
			if !number(key.Time, 0, d.Duration) || !vector(key.Position, false) || !number(key.Yaw, -10000, 10000) || i > 0 && key.Time-track.Keys[i-1].Time < .01-1e-9 {
				return ErrInvalid
			}
		}
	}
	// A cut is unambiguous: adjacent shots may meet but cannot overlap.
	for i, a := range d.Shots {
		for _, b := range d.Shots[i+1:] {
			if a.Start < b.End && b.Start < a.End {
				return ErrInvalid
			}
		}
	}
	return nil
}
