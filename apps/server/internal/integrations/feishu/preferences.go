package feishu

import (
	"context"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
)

// SaveCapabilities changes local execution permissions; provider consent is a separate action.
func (s *Service) SaveCapabilities(ctx context.Context, user, session string, version int64,
	selected []string) (Status, error) {
	selection, err := normalizeCapabilities(selected)
	if err != nil || version < 0 {
		return Status{}, ErrInvalid
	}
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := activeSession(tx, user, digest(session)); err != nil {
			return err
		}
		row := newConnection(user)
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "user_id=?", user).Error; err != nil {
			return err
		}
		if row.Version != version {
			return ErrConflict
		}
		if slices.Equal(row.SelectedCapabilities, selection) {
			return nil
		}
		if err := cancelSetups(tx, user); err != nil {
			return err
		}
		if err := tx.Where("user_id=?", user).Delete(&oauthRequest{}).Error; err != nil {
			return err
		}
		return tx.Model(&row).Updates(map[string]any{"selected_capabilities": capabilitiesJSON(selection),
			"selected_user_scopes": capabilitiesJSON(legacyUserScopes(row, selection)),
			"version":              gorm.Expr("version+1"), "updated_at": time.Now()}).Error
	})
	if err != nil {
		return Status{}, err
	}
	return s.Status(ctx, user, session)
}

func enabled(row connection, capability string) bool {
	required := strings.Fields(selectionScopes([]string{capability}))
	return slices.Contains(row.SelectedCapabilities, capability) &&
		containsScopes(strings.Join(row.SelectedUserScopes, " "), required...)
}

func permittedCapabilities(row connection) []string {
	result := []string{}
	for _, capability := range grantCapabilities(row.Scopes) {
		if enabled(row, capability) {
			result = append(result, capability)
		}
	}
	return result
}

func (s *Service) documentAccess(ctx context.Context, user, kind string) (connection, tokenResponse, error) {
	capability := "read_docx_link"
	required := []string{"docx:document:readonly"}
	if kind == "wiki" {
		capability = "read_wiki_docx_link"
		required = append(required, "wiki:wiki:readonly")
	}
	row, token, err := s.access(ctx, user, capability)
	if err == nil && !containsScopes(token.Scope, required...) {
		err = ErrScope
	}
	return row, token, err
}
