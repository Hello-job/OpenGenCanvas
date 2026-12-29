package plugins

import (
	"context"
	"errors"
	"slices"
	"sort"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/platform"
)

func active(tx *gorm.DB, user string, admin bool) error {
	var account auth.User
	if err := tx.First(&account, "id = ? AND NOT disabled", user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return auth.ErrUnauthorized
		}
		return err
	}
	if admin && account.Role != "admin" {
		return auth.ErrForbidden
	}
	return nil
}

func (s *Service) view(tx *gorm.DB, user, id string) (View, error) {
	adapter, err := s.adapter(id)
	if err != nil {
		return View{}, err
	}
	view := View{Definition: adapter.Definition(), AvailableTools: []Tool{},
		Installation: Installation{PluginID: id, Tools: []string{}}}
	if err := tx.First(&view.Setting, "id = ?", id).Error; err != nil {
		return view, err
	}
	err = tx.First(&view.Installation, "user_id = ? AND plugin_id = ?", user, id).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return view, err
	}
	view.Connection, err = adapter.Connection(tx, user)
	if err != nil {
		return view, err
	}
	if view.Setting.Enabled && view.Installation.Installed && view.Installation.Enabled {
		for _, tool := range view.Definition.Tools {
			if slices.Contains(view.Installation.Tools, tool.Name) &&
				adapter.Available(tool, view.Connection.Capabilities) {
				view.AvailableTools = append(view.AvailableTools, tool)
			}
		}
	}
	return view, nil
}

func (s *Service) Get(ctx context.Context, user, id string) (View, error) {
	tx := s.DB.WithContext(ctx)
	if err := active(tx, user, false); err != nil {
		return View{}, err
	}
	return s.view(tx, user, id)
}
func (s *Service) Catalog(ctx context.Context, user string) ([]View, error) {
	tx := s.DB.WithContext(ctx)
	if err := active(tx, user, false); err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(s.adapters))
	for id := range s.adapters {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	views := make([]View, 0, len(ids))
	for _, id := range ids {
		view, err := s.view(tx, user, id)
		if err != nil {
			return nil, err
		}
		views = append(views, view)
	}
	return views, nil
}

// Save uses a retained tombstone version so remove/reinstall cannot revive an old run.
func (s *Service) Save(ctx context.Context, user, id string, version int64,
	enabled bool, tools []string) (View, error) {
	adapter, err := s.adapter(id)
	if err != nil {
		return View{}, err
	}
	if version < 0 || tools == nil || len(tools) > 32 {
		return View{}, ErrInvalid
	}
	names := map[string]bool{}
	for _, tool := range adapter.Definition().Tools {
		names[tool.Name] = true
	}
	seen := map[string]bool{}
	for _, name := range tools {
		if !names[name] || seen[name] {
			return View{}, ErrInvalid
		}
		seen[name] = true
	}
	selected := slices.Clone(tools)
	sort.Strings(selected)
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := active(tx, user, false); err != nil {
			return err
		}
		var row Installation
		err := tx.First(&row, "user_id = ? AND plugin_id = ?", user, id).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			if version != 0 {
				return ErrConflict
			}
			return tx.Create(&Installation{UserID: user, PluginID: id, Installed: true, Enabled: enabled,
				Tools: selected, Version: 1, Generation: 1}).Error
		}
		if err != nil {
			return err
		}
		if row.Version != version {
			return ErrConflict
		}
		return tx.Model(&row).Updates(map[string]any{"installed": true, "enabled": enabled,
			"tools": jsonValue(selected), "version": row.Version + 1, "generation": row.Generation + 1}).Error
	})
	if err != nil {
		return View{}, err
	}
	return s.Get(ctx, user, id)
}

func (s *Service) Remove(ctx context.Context, user, id string, version int64) error {
	if _, err := s.adapter(id); err != nil {
		return err
	}
	if version < 1 {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := active(tx, user, false); err != nil {
			return err
		}
		result := tx.Model(&Installation{}).Where("user_id = ? AND plugin_id = ? AND version = ?", user, id, version).
			Updates(map[string]any{"installed": false, "enabled": false, "version": version + 1,
				"generation": gorm.Expr("generation+1")})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		return nil
	})
}

func (s *Service) Configure(ctx context.Context, user, id string, version int64, enabled bool) (Setting, error) {
	if _, err := s.adapter(id); err != nil {
		return Setting{}, err
	}
	if version < 1 {
		return Setting{}, ErrInvalid
	}
	row := Setting{ID: id, Enabled: enabled, Version: version + 1}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := active(tx, user, true); err != nil {
			return err
		}
		result := tx.Model(&Setting{}).Where("id = ? AND version = ?", id, version).
			Updates(map[string]any{"enabled": enabled, "version": version + 1})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		return nil
	})
	return row, err
}

func (s *Service) Test(ctx context.Context, user, id string) error {
	view, err := s.Get(ctx, user, id)
	if err != nil {
		return err
	}
	if !view.Setting.Enabled || !view.Installation.Installed {
		return ErrDisabled
	}
	adapter, _ := s.adapter(id)
	return adapter.Test(ctx, user)
}

// LockSettings protects admission/finalization against simultaneous policy changes.
func (s *Service) LockSettings(tx *gorm.DB, user string) error {
	if err := platform.LockUser(tx, user); err != nil {
		return err
	}
	var settings []Setting
	return tx.Clauses(clause.Locking{Strength: "SHARE"}).Order("id").Find(&settings).Error
}
