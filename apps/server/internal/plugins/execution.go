package plugins

import (
	"context"
	"encoding/json"
	"slices"
	"sort"
	"time"

	"gorm.io/gorm"
)

func jsonValue(value any) json.RawMessage {
	data, _ := json.Marshal(value)
	return data
}

// Freeze resolves only local state, inside the run acceptance transaction. No upstream I/O.
// A nil selection inherits enabled installations; an empty selection explicitly disables all plugins.
func (s *Service) Freeze(tx *gorm.DB, user string, selection []string) ([]Binding, error) {
	if err := s.LockSettings(tx, user); err != nil {
		return nil, err
	}
	if err := active(tx, user, false); err != nil {
		return nil, err
	}
	ids := slices.Clone(selection)
	if selection == nil {
		if err := tx.Model(&Installation{}).Where("user_id = ? AND installed AND enabled", user).
			Order("plugin_id").Pluck("plugin_id", &ids).Error; err != nil {
			return nil, err
		}
	}
	if len(ids) > 32 {
		return nil, ErrInvalid
	}
	sort.Strings(ids)
	bindings := []Binding{}
	toolCount := 0
	for i, id := range ids {
		if i > 0 && id == ids[i-1] {
			return nil, ErrInvalid
		}
		view, err := s.view(tx, user, id)
		if err != nil {
			return nil, err
		}
		if !view.Setting.Enabled || !view.Installation.Installed || !view.Installation.Enabled {
			if selection != nil {
				return nil, ErrDisabled
			}
			continue
		}
		toolCount += len(view.AvailableTools)
		if toolCount > 32 {
			return nil, ErrInvalid
		}
		bindings = append(bindings, Binding{PluginID: id, Revision: view.Definition.Revision,
			Instructions:   view.Definition.Instructions,
			SettingVersion: view.Setting.Version, InstallationGeneration: view.Installation.Generation,
			GrantGeneration: view.Connection.Generation, Capabilities: view.Connection.Capabilities,
			Tools: view.AvailableTools})
	}
	return bindings, nil
}

func Find(bindings []Binding, name string) (Binding, bool) {
	for _, binding := range bindings {
		for _, tool := range binding.Tools {
			if tool.Name == name {
				return binding, true
			}
		}
	}
	return Binding{}, false
}

// Validate is called both before dispatch and in the transaction that commits the result.
func (s *Service) Validate(tx *gorm.DB, user string, binding Binding, name string) error {
	if err := s.LockSettings(tx, user); err != nil {
		return err
	}
	if err := active(tx, user, false); err != nil {
		return err
	}
	view, err := s.view(tx, user, binding.PluginID)
	if err != nil {
		return err
	}
	if !view.Setting.Enabled || !view.Installation.Installed || !view.Installation.Enabled {
		return ErrDisabled
	}
	if view.Definition.Revision != binding.Revision || view.Setting.Version != binding.SettingVersion ||
		view.Installation.Generation != binding.InstallationGeneration ||
		view.Connection.Generation != binding.GrantGeneration {
		return ErrChanged
	}
	if _, ok := Find([]Binding{binding}, name); !ok {
		return ErrTool
	}
	for _, tool := range view.AvailableTools {
		if tool.Name == name {
			return nil
		}
	}
	return ErrTool
}

func (s *Service) Execute(ctx context.Context, user string, binding Binding, name string,
	args json.RawMessage) (any, error) {
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return s.Validate(tx, user, binding, name) })
	if err != nil {
		return nil, err
	}
	adapter, err := s.adapter(binding.PluginID)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return adapter.Execute(ctx, user, binding, name, args)
}
