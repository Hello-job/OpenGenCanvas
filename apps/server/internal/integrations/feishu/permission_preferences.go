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

type PermissionSelection struct {
	Version        int64    `json:"version"`
	CatalogVersion string   `json:"catalogVersion"`
	UserScopes     []string `json:"userScopes"`
	TenantScopes   []string `json:"tenantScopes"`
}

func (s *Service) SavePermissions(ctx context.Context, user, session string, in PermissionSelection) (Status, error) {
	if in.CatalogVersion != fullCatalog.Version {
		return Status{}, ErrConflict
	}
	users, err := normalizePermissionScopes(in.UserScopes, "user")
	if err != nil || in.Version < 0 {
		return Status{}, ErrInvalid
	}
	tenants, err := normalizePermissionScopes(in.TenantScopes, "tenant")
	if err != nil {
		return Status{}, err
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
		if row.Version != in.Version {
			return ErrConflict
		}
		if slices.Equal(row.SelectedUserScopes, users) && slices.Equal(row.SelectedTenantScopes, tenants) {
			return nil
		}
		if err := cancelSetups(tx, user); err != nil {
			return err
		}
		if err := tx.Where("user_id=?", user).Delete(&oauthRequest{}).Error; err != nil {
			return err
		}
		return tx.Model(&row).Updates(map[string]any{"selected_user_scopes": capabilitiesJSON(users),
			"selected_tenant_scopes": capabilitiesJSON(tenants),
			"selected_capabilities":  capabilitiesJSON(grantCapabilities(strings.Join(users, " "))),
			"version":                gorm.Expr("version+1"), "updated_at": time.Now()}).Error
	})
	if err != nil {
		return Status{}, err
	}
	return s.Status(ctx, user, session)
}

func newConnection(user string) connection {
	return connection{UserID: user, Status: "disconnected", SelectedCapabilities: allCapabilities(),
		SelectedUserScopes: strings.Fields(RequestedScopes), SelectedTenantScopes: []string{}}
}

// Legacy tool-selection clients only replace the document scopes they understand.
func legacyUserScopes(row connection, selected []string) []string {
	result := strings.Fields(selectionScopes(selected))
	for _, scope := range row.SelectedUserScopes {
		if !containsScopes(RequestedScopes, scope) {
			result = append(result, scope)
		}
	}
	if len(result) > 0 && !slices.Contains(result, "offline_access") {
		result = append(result, "offline_access")
	}
	return result
}
