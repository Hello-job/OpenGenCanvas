package generation

import (
	"context"
	"time"

	"gorm.io/gorm/clause"
)

// ImageStyleEntry contains only per-account picker activity. Style templates stay in the catalog.
type ImageStyleEntry struct {
	UserID     string     `json:"-" gorm:"primaryKey"`
	StyleID    string     `json:"styleId" gorm:"primaryKey"`
	Favorite   bool       `json:"favorite"`
	LastUsedAt *time.Time `json:"lastUsedAt,omitempty"`
}

func (ImageStyleEntry) TableName() string { return "image_style_library" }

func (s *Service) ImageStyleLibrary(ctx context.Context, user string) ([]ImageStyleEntry, error) {
	rows := []ImageStyleEntry{}
	err := s.DB.ORM.WithContext(ctx).Where("user_id = ? AND (favorite OR last_used_at IS NOT NULL)", user).
		Order("last_used_at DESC NULLS LAST, style_id").Find(&rows).Error
	return rows, err
}

func (s *Service) UpdateImageStyleLibrary(ctx context.Context, user, id, action string) error {
	found := false
	for _, style := range imageStyles {
		if style.ID == id {
			found = true
			break
		}
	}
	if !found {
		return ErrStyleInvalid
	}
	row := ImageStyleEntry{UserID: user, StyleID: id}
	field := "favorite"
	switch action {
	case "favorite", "unfavorite":
		row.Favorite = action == "favorite"
	case "use":
		now := time.Now().UTC()
		row.LastUsedAt = &now
		field = "last_used_at"
	default:
		return ErrInvalid
	}
	return s.DB.ORM.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}, {Name: "style_id"}},
		DoUpdates: clause.AssignmentColumns([]string{field}),
	}).Create(&row).Error
}
