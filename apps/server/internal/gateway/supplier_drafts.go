package gateway

import (
	"gorm.io/gorm"
)

type SupplierCostDraft struct {
	Copied           bool
	ModelID          string
	TemplateRevision string
	Tiers            []SupplierDraftTier  `gorm:"serializer:json"`
	Source           *SupplierDraftSource `gorm:"serializer:json"`
}

// Account quotes are only relevant to the connection and model revision audited.
func SupplierDrafts(tx *gorm.DB) (map[string]SupplierCostDraft, error) {
	var rows []SupplierCostDraft
	err := tx.Table("model_supplier_cost_drafts d").
		Select("d.model_id, d.template_revision, d.tiers, d.source, d.copied").
		Joins("JOIN published_models p ON p.id = d.model_id AND p.connection_id = d.connection_id").
		Joins("JOIN provider_connections c ON c.id = d.connection_id AND c.version = d.connection_version").
		Where("p.archived_at IS NULL").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make(map[string]SupplierCostDraft, len(rows))
	for _, r := range rows {
		out[r.ModelID] = r
	}
	return out, nil
}
