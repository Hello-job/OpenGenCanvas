package storage

import "context"

// PutModelObject is only called after the studio GLB container/graph validator.
// Model files remain private objects and use the same configured storage profile.
func (s *Store) PutModelObject(ctx context.Context, profile *string, key string, data []byte) (Object, error) {
	if len(data) < 20 || len(data) > 30*1024*1024 {
		return Object{}, ErrInvalid
	}
	return s.putInspectedObject(ctx, profile, key, data, Info{MIME: "model/gltf-binary", Size: int64(len(data))})
}
