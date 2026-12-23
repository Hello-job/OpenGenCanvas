package models

import (
	"context"
	"math"
	"strings"

	"gorm.io/gorm"
)

// Explicit allowlist. Connection credentials, request headers, health, IDs,
// publication links, tariffs and historical snapshots are environment-local.
type TransferModel struct {
	SortOrder    *int                  `json:"sortOrder,omitempty"`
	Presentation *TransferPresentation `json:"presentation,omitempty"`
	Name         string                `json:"name"`
	TemplateID   string                `json:"templateId"`

	UpstreamModel    *string                      `json:"upstreamModel,omitempty"`
	ChatConfig       *ChatConfig                  `json:"chatConfig,omitempty"`
	CustomMedia      *CustomMedia                 `json:"customMedia,omitempty"`
	Overrides        map[string]ParameterOverride `json:"overrides"`
	UpstreamVariants UpstreamVariants             `json:"upstreamVariants,omitempty"`
}
type TransferPresentation struct {
	Tags        []string `json:"tags"`
	Icon        string   `json:"icon"`
	Description string   `json:"description"`
}
type ChannelBundle struct {
	SortOrder      *int            `json:"sortOrder,omitempty"`
	Format         int             `json:"format"`
	Name           string          `json:"name"`
	Provider       string          `json:"provider"`
	BaseURL        string          `json:"baseUrl"`
	NewAPIReceipts bool            `json:"newApiReceipts"`
	Timeout        int             `json:"requestTimeoutSeconds"`
	Concurrency    int             `json:"concurrencyLimit"`
	Models         []TransferModel `json:"models"`
}

func (s *Directory) ExportChannel(ctx context.Context, id string) (ChannelBundle, error) {
	var b ChannelBundle
	if !ValidID(id) {
		return b, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		var c Connection
		if err := tx.First(&c, "id=?", id).Error; err != nil {
			return LookupError(err)
		}
		if _, err := endpoint(c.Provider, c.BaseURL); err != nil {
			return ErrInvalid
		}
		b = ChannelBundle{Format: 1, Name: c.Name, Provider: c.Provider, SortOrder: &c.SortOrder,
			BaseURL: c.BaseURL, NewAPIReceipts: c.NewAPIReceipts,
			Timeout: c.RequestTimeoutSeconds, Concurrency: c.ConcurrencyLimit, Models: []TransferModel{}}
		var rows []Published
		if err := tx.Where("connection_id=? AND archived_at IS NULL", id).
			Order("sort_order,created_at,id").Find(&rows).Error; err != nil {
			return err
		}
		for i := range rows {
			r := &rows[i]
			if err := decodeChatConfig(r); err != nil {
				return err
			}
			if err := decodeOverrides(r); err != nil {
				return err
			}
			b.Models = append(b.Models, TransferModel{Name: r.Name, SortOrder: &r.SortOrder,
				Presentation: &TransferPresentation{Tags: append([]string{}, r.Tags...),
					Icon: r.DisplayIcon, Description: r.DisplayDescription},
				TemplateID: r.TemplateID,
				ChatConfig: r.ChatConfig, UpstreamModel: r.UpstreamModel,
				CustomMedia: r.CustomMedia, Overrides: r.Overrides,
				UpstreamVariants: r.UpstreamVariants})
		}
		return nil
	})
	return b, err
}

func (b ChannelBundle) Hash() string { return Fingerprint(b) }

func (r TransferModel) DisabledInput(connection string) ModelInput {
	disabled := false
	return ModelInput{Name: r.Name, ConnectionID: connection, TemplateID: r.TemplateID,
		Enabled: &disabled, UpstreamModel: r.UpstreamModel, ChatConfig: r.ChatConfig,
		CustomMedia: r.CustomMedia, Overrides: &r.Overrides, UpstreamVariants: &r.UpstreamVariants}
}

func transferPosition(value int) bool { return value >= 0 && value <= math.MaxInt32 }

// SaveTransferModel applies optional presentation fields in the same transaction as the binding.
// Older bundle versions with omitted fields preserve the target's presentation and position.
func (s *Directory) SaveTransferModel(ctx context.Context, id string,
	in ModelInput, r TransferModel) (Published, error) {
	var row Published
	if r.SortOrder != nil && (*r.SortOrder < 0 || *r.SortOrder > 1000000) {
		return row, ErrInvalid
	}
	var tags []string
	var display Presentation
	if p := r.Presentation; p != nil {
		var err error
		tags, err = normalizeModelTags(p.Tags)
		display = Presentation{Icon: p.Icon, Description: strings.TrimSpace(p.Description)}
		if p.Tags == nil || err != nil || !display.Valid() {
			return row, ErrInvalid
		}
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		row, err = s.WithDB(tx).SaveModel(ctx, id, in)
		if err != nil {
			return err
		}
		var columns []string
		if r.Presentation != nil {
			row.Tags, row.DisplayIcon, row.DisplayDescription = tags, display.Icon, display.Description
			columns = append(columns, "Tags", "DisplayIcon", "DisplayDescription")
		}
		if r.SortOrder != nil {
			row.SortOrder = *r.SortOrder
			columns = append(columns, "SortOrder")
		}
		if len(columns) == 0 {
			return nil
		}
		return tx.Model(&row).Select(columns).Updates(&row).Error
	})
	return row, err
}

// SetTransferOrder is used by preview, import and restore while holding the catalog lock.
func (s *Directory) SetTransferOrder(ctx context.Context, id string, position int) error {
	if !ValidID(id) || !transferPosition(position) {
		return ErrInvalid
	}
	result := s.DB.WithContext(ctx).Model(&Connection{}).Where("id=?", id).UpdateColumn("sort_order", position)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrConflict
	}
	return nil
}

func (b ChannelBundle) Validate() error {
	if b.Format != 1 || len(b.Models) > 100 || b.Models == nil {
		return ErrInvalid
	}
	if _, err := endpoint(b.Provider, b.BaseURL); err != nil {
		return ErrInvalid
	}

	return nil
}
