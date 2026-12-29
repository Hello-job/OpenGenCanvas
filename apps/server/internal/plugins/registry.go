package plugins

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/integrations/feishu"
)

// NewBuiltin is the sole registration point for implemented adapters. Catalog entries cannot grant code execution.
func NewBuiltin(db *gorm.DB, service *feishu.Service) *Service {
	return New(db, Feishu{Service: service})
}
func (s *Service) Handles(name string) bool {
	for _, adapter := range s.adapters {
		for _, tool := range adapter.Definition().Tools {
			if tool.Name == name {
				return true
			}
		}
	}
	return false
}
