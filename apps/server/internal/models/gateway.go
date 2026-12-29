package models

import (
	"context"
	"encoding/json"
	"os"
	"slices"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/newapi"
)

// Reserved for importing the former deployment gateway during an explicit one-shot import.
const GatewayConnectionID = "75202a4d-b91c-41fd-91a9-03edd729a502"

// Profiles describe chat capabilities explicitly approved for this deployment gateway.
func legacyGatewayProfiles(raw string) (map[string]ChatConfig, error) {
	if raw == "" {
		return nil, nil
	}
	var profiles map[string]ChatConfig
	if err := json.Unmarshal([]byte(raw), &profiles); err != nil || profiles == nil {
		return nil, ErrInvalid
	}
	for id, cfg := range profiles {
		if !validChatModelID(id) ||
			cfg.CompatibilityProfile == "gemini-native-v1" || validateChatConfig(cfg, true) != nil {
			return nil, ErrInvalid
		}
	}
	return profiles, nil
}

func (s *Directory) SyncGatewayChats(ctx context.Context, catalog []newapi.Model) ([]Published, error) {
	tx := s.DB.WithContext(ctx)
	// Previously published capabilities belong to this connection. Refreshing its
	// directory must preserve those bindings, including a model that reappears.
	var saved []Published
	if err := tx.Where("connection_id=? AND template_id=? AND archived_at IS NULL",
		GatewayConnectionID, ChatTemplateID).Find(&saved).Error; err != nil {
		return nil, err
	}
	presets := map[string]ChatPreset{}
	profiles, err := legacyGatewayProfiles(os.Getenv("NEW_API_CHAT_PROFILES"))
	if err != nil {
		return nil, err
	}
	for id, cfg := range profiles {
		presets[id] = ChatPreset{ID: id, Name: id, Config: cfg}
	}
	for _, row := range saved {
		if err := decodeChatConfig(&row); err != nil {
			return nil, err
		}
		if row.AdminManaged && !row.Enabled {
			delete(presets, *row.UpstreamModel)
			continue
		}
		presets[*row.UpstreamModel] = ChatPreset{ID: *row.UpstreamModel, Name: row.Name, Config: *row.ChatConfig}
	}
	active := []Published{}
	seen := map[string]bool{}
	for _, entry := range catalog {
		preset, ok := presets[entry.ID]
		if seen[entry.ID] || !ok || !slices.Contains(entry.Endpoints, "openai") {
			continue
		}
		seen[entry.ID] = true
		row, err := syncGatewayChat(tx, preset)
		if err != nil {
			return nil, err
		}
		active = append(active, row)
	}
	missing := tx.Model(&Published{}).
		Where("connection_id=? AND template_id=? AND enabled AND NOT admin_managed",
			GatewayConnectionID, ChatTemplateID)
	if len(active) > 0 {
		ids := make([]string, 0, len(active))
		for _, row := range active {
			ids = append(ids, row.ID)
		}
		missing = missing.Where("id NOT IN ?", ids)
	}
	return active, missing.Updates(map[string]any{"enabled": false, "version": gorm.Expr("version+1")}).Error
}

// GatewayForSync is called inside the catalog transaction. Take the same lock as
// connection edits before reading the address and credential used to fetch the directory.
func (s *Directory) GatewayForSync(ctx context.Context, fallback *newapi.Client) (*newapi.Client, error) {
	if err := LockCatalogTx(s.DB.WithContext(ctx)); err != nil {
		return nil, err
	}
	var row Connection
	if err := s.DB.WithContext(ctx).First(&row, "id=?", GatewayConnectionID).Error; err != nil {
		return nil, err
	}
	if !row.Enabled {
		return nil, nil
	}
	if !row.NewAPIReceipts {
		return nil, ErrInvalid
	}
	runtime, err := s.runtime(row)
	if err != nil {
		return nil, err
	}
	return fallback.Bound(runtime.BaseURL, runtime.APIKey, runtime.Headers)
}

// BootstrapChannel inserts the deployment connection once and upgrades older rows that used a service token.
func (s *Directory) BootstrapChannel(ctx context.Context, gateway *newapi.Client, key string) error {
	if gateway == nil || !s.Configured() || key == "" {
		return ErrKey
	}
	s.Deployment = gateway
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		target := gateway.ChatBaseURL()
		connection := Connection{ID: GatewayConnectionID, Name: "New API", NewAPIReceipts: true,
			Provider: "openai-compatible", BaseURL: target, EncryptedKey: seal(s.cipher, GatewayConnectionID, key),
			Enabled: true, Version: 1, RequestTimeoutSeconds: 120, ConcurrencyLimit: 2}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&connection).Error; err != nil {
			return err
		}
		return tx.Model(&Connection{}).
			Where("id=? AND base_url=? AND octet_length(encrypted_key)=0", GatewayConnectionID, target).
			Updates(map[string]any{"encrypted_key": connection.EncryptedKey, "version": gorm.Expr("version+1")}).Error
	})
}

func syncGatewayChat(tx *gorm.DB, preset ChatPreset) (Published, error) {
	var row Published
	found := tx.Where("connection_id=? AND upstream_model=? AND archived_at IS NULL", GatewayConnectionID, preset.ID).
		Limit(1).Find(&row)
	if found.Error != nil {
		return row, found.Error
	}
	if found.RowsAffected > 0 {
		if row.Enabled || row.AdminManaged {
			return row, nil
		}
		row.Enabled = true
		row.Version++
		return row, tx.Model(&row).Select("enabled", "version").Updates(&row).Error
	}
	preset.Config.IncludeUsage = true
	cfg, err := json.Marshal(preset.Config)
	if err != nil {
		return row, err
	}
	raw := string(cfg)
	row = Published{ID: NewID(), Name: preset.Name, ConnectionID: GatewayConnectionID, TemplateID: ChatTemplateID,
		UpstreamModel: &preset.ID, ChatConfigJSON: &raw, Enabled: true, Version: 1, OverridesJSON: "{}"}
	return row, tx.Create(&row).Error
}

func updateReceiptMode(row *Connection, enabled *bool) error {
	if enabled != nil {
		row.NewAPIReceipts = *enabled
	}
	if row.NewAPIReceipts && !strings.HasSuffix(row.BaseURL, "/v1") {
		return ErrInvalid
	}
	return nil
}
