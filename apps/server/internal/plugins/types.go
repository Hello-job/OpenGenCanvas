// Package plugins owns user plugin installations and bounded Agent tool execution.
package plugins

import (
	"context"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
)

var (
	ErrInvalid     = errors.New("invalid_plugin_request")
	ErrConflict    = errors.New("plugin_version_conflict")
	ErrNotFound    = errors.New("plugin_not_found")
	ErrDisabled    = errors.New("plugin_disabled")
	ErrChanged     = errors.New("plugin_authorization_changed")
	ErrTool        = errors.New("plugin_tool_not_allowed")
	ErrUnavailable = errors.New("plugin_unavailable")
)

// Tool is the public, credential-free contract delivered to the Agent runtime.
type Tool struct {
	Name        string         `json:"name"`
	Label       string         `json:"label"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}

type Definition struct {
	Instructions   string `json:"-"`
	ID             string `json:"id"`
	Name           string `json:"name"`
	Revision       string `json:"revision"`
	Kind           string `json:"kind"`
	Tools          []Tool `json:"tools"`
	ConnectionPath string `json:"connectionPath"`
}

type Setting struct {
	ID      string `json:"id" gorm:"primaryKey"`
	Enabled bool   `json:"enabled"`
	Version int64  `json:"version"`
}

func (Setting) TableName() string { return "plugin_settings" }

type Installation struct {
	UserID     string   `json:"-" gorm:"primaryKey"`
	PluginID   string   `json:"pluginId" gorm:"primaryKey"`
	Installed  bool     `json:"installed"`
	Enabled    bool     `json:"enabled"`
	Tools      []string `json:"tools" gorm:"serializer:json;type:jsonb"`
	Version    int64    `json:"version"`
	Generation int64    `json:"-"`
}

func (Installation) TableName() string { return "plugin_installations" }

type Connection struct {
	State        string   `json:"state"`
	DisplayName  string   `json:"displayName"`
	Capabilities []string `json:"capabilities"`
	Generation   int64    `json:"-"`
}

type View struct {
	Definition     Definition   `json:"definition"`
	Setting        Setting      `json:"setting"`
	Installation   Installation `json:"installation"`
	Connection     Connection   `json:"connection"`
	AvailableTools []Tool       `json:"availableTools"`
}

// Binding is an immutable run snapshot; credentials remain in the provider service.
type Binding struct {
	Instructions           string   `json:"instructions"`
	SettingVersion         int64    `json:"settingVersion"`
	PluginID               string   `json:"pluginId"`
	Revision               string   `json:"revision"`
	InstallationGeneration int64    `json:"installationGeneration"`
	GrantGeneration        int64    `json:"grantGeneration"`
	Capabilities           []string `json:"capabilities"`
	Tools                  []Tool   `json:"tools"`
}

type Adapter interface {
	Definition() Definition
	Connection(*gorm.DB, string) (Connection, error)
	Available(Tool, []string) bool
	Execute(context.Context, string, Binding, string, json.RawMessage) (any, error)
	Test(context.Context, string) error
}

type Service struct {
	DB       *gorm.DB
	adapters map[string]Adapter
}

func New(db *gorm.DB, adapters ...Adapter) *Service {
	s := &Service{DB: db, adapters: make(map[string]Adapter)}
	for _, adapter := range adapters {
		s.adapters[adapter.Definition().ID] = adapter
	}
	return s
}

func (s *Service) adapter(id string) (Adapter, error) {
	adapter, ok := s.adapters[id]
	if !ok {
		return nil, ErrNotFound
	}
	return adapter, nil
}
