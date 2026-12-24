package models

import (
	"gorm.io/gorm"
)

// AdminScope filters the preset marketplace only. Every channel can bind multiple protocols.
type AdminScope string

const (
	MediaScope AdminScope = "media"
	AgentScope AdminScope = "agent"
)

func ChannelModels(db *gorm.DB) *gorm.DB {
	return db.Where("archived_at IS NULL AND connection_id IS NOT NULL")
}

func (s *Directory) AdminCatalog() []Template {
	rows := []Template{}
	for _, t := range Catalog() {
		if t.Provider == "apimart" && !CuratedSelection(t.Kind, t.ID) {
			continue
		}
		rows = append(rows, adminTemplate(t))
	}
	return rows
}

func adminTemplate(t Template) Template {
	t.CanGenerate = executable(t)
	t.TokenMetering = t.ReportsTokens()
	if t.Execution != nil {
		t.ImageOperations = t.Execution.ImageOperations
		t.MinImages = t.Execution.MinImages
		t.MaxImages = t.Execution.MaxImages
		t.MinVideos = t.Execution.MinVideos
		t.MaxVideos = t.Execution.MaxVideos
		t.UnavailableReason = t.Execution.UnavailableReason
		t.Execution = nil
	}
	return t
}
