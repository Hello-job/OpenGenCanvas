package canvas

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

// PersonalContext fences domains whose sessions, memory and jobs have not yet
// migrated. Being a canvas creator does not make team content personal.
func (s *Service) PersonalContext(tx *gorm.DB, user, id string) error {
	p, err := s.Context(tx, user, id, scope.Read)
	if err != nil {
		return err
	}
	if p.Kind != "personal" {
		return scope.ErrFeatureUnavailable
	}
	return nil
}
