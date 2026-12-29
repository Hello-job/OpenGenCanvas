package credits

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

// Only the server can pair source and destination IDs. The transfer transaction
// holds the catalog lock and validates that the ordered model definitions match.
func CopyPricing(directory *storefront.Service, actor string) storefront.CopyPricingFunc {
	return func(tx *gorm.DB, source, created string, targets []string) (storefront.PricingCopy, string, error) {
		var counts storefront.PricingCopy
		if err := admin(tx, actor); err != nil {
			return counts, "", err
		}
		var rows []models.Published
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("connection_id=? AND archived_at IS NULL", source).
			Order("sort_order,id").Find(&rows).Error; err != nil {
			return counts, "", err
		}
		if len(rows) != len(targets) {
			return counts, "", models.ErrConflict
		}
		defs, err := directory.WithDB(tx).PricingDefinitions(tx.Statement.Context)
		if err != nil {
			return counts, "", err
		}
		byID := make(map[string]models.PricingDefinition, len(defs))
		for _, d := range defs {
			byID[d.ID] = d
		}
		stamp := sha256.New()
		for i, r := range rows {
			from, to := byID[r.ID], byID[targets[i]]
			if from.ConnectionID != source || to.ConnectionID != created {
				return counts, "", models.ErrConflict
			}
			state, err := readCopySource(tx, from)
			if err != nil {
				return counts, "", err
			}
			if err := json.NewEncoder(stamp).Encode(state); err != nil {
				return counts, "", err
			}
			if err := state.copy(tx, actor, to, &counts); err != nil {
				return counts, "", err
			}
		}
		return counts, hex.EncodeToString(stamp.Sum(nil)), nil
	}
}

type copySource struct {
	ID, Revision                                 string
	ConnectionVersion, ModelVersion, BookVersion int64
	Sale                                         *Price
	Cost                                         gateway.Procurement
	Draft                                        *copyDraft
}
type copyDraft struct {
	TemplateRevision  string
	ConnectionVersion int64
	CheckedAt         time.Time
	Tiers             []gateway.SupplierDraftTier `gorm:"serializer:json"`
}

func readCopySource(tx *gorm.DB, d models.PricingDefinition) (copySource, error) {
	state := copySource{ID: d.ID, Revision: d.Revision,
		ConnectionVersion: d.ConnectionVersion, ModelVersion: d.ChannelVersion}
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,108))", d.ID).Error; err != nil {
		return state, err
	}
	var item PriceModel
	item.Model.ID = d.ID
	if err := item.readPublishedPrice(tx); err != nil {
		return state, err
	}
	state.BookVersion, state.Sale = item.Version, item.Price
	cost, err := gateway.CurrentProcurement(tx, d.ID)
	if err != nil {
		return state, err
	}
	state.Cost = cost
	var draft copyDraft
	err = tx.Table("model_supplier_cost_drafts").Clauses(clause.Locking{Strength: "SHARE"}).
		Where("model_id=? AND connection_id=?", d.ID, d.ConnectionID).Take(&draft).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return state, nil
	}
	state.Draft = &draft
	return state, err
}

func (s copySource) copy(tx *gorm.DB, actor string, to models.PricingDefinition, counts *storefront.PricingCopy) error {
	if sale := s.Sale; sale != nil {
		if sale.TemplateRevision != s.Revision {
			counts.Skipped++
		} else {
			if err := copySale(tx, actor, to, sale.Rules); err != nil {
				return err
			}
			counts.Sales++
		}
	}
	if p := s.Cost; p.ID != "" {
		if p.TemplateRevision != s.Revision {
			counts.Skipped++
		} else {
			p.ID, p.ModelID, p.CreatedBy, p.CreatedAt = newID(), to.ID, actor, time.Time{}
			p.TemplateRevision, p.Version = to.Revision, 1
			if p.Validate(to) != nil {
				return models.ErrInvalid
			}
			if err := tx.Create(&p).Error; err != nil {
				return err
			}
			counts.Procurement++
		}
	}
	d := s.Draft
	if d == nil {
		return nil
	}
	if d.TemplateRevision != s.Revision || d.ConnectionVersion != s.ConnectionVersion {
		counts.Skipped++
		return nil
	}
	tiers, err := json.Marshal(d.Tiers)
	if err != nil {
		return err
	}
	// Drop source account metadata. Preserve the original observation date.
	err = tx.Table("model_supplier_cost_drafts").Create(map[string]any{
		"model_id": to.ID, "template_revision": to.Revision, "connection_id": to.ConnectionID,
		"connection_version": to.ConnectionVersion, "tiers": string(tiers), "checked_at": d.CheckedAt, "copied": true,
	}).Error
	if err == nil {
		counts.Drafts++
	}
	return err
}

func copySale(tx *gorm.DB, actor string, to models.PricingDefinition, rules []Rule) error {
	if len(rules) == 0 {
		return models.ErrInvalid
	}
	// Preserve the exact compiled retail tariff. A copy must not reprice against
	// today's markup or turn a receipt conversion into a fixed platform charge.
	if rules[0].Settlement == GatewaySettlement {
		if rules[0].GatewayFixedRate == "" && !to.GatewayPricing {
			return models.ErrInvalid
		}
		if len(rules[0].When) != 0 || to.Kind == "image" && len(rules) > 1 && !validPortableGateway(to, rules) {
			return models.ErrInvalid
		}
		if err := applyGatewayRate(tx, to.ConnectionID, rules[0].GatewayFixedRate, rules); err != nil {
			return models.ErrInvalid
		}
	} else if validateModelPrices(to, rules) != nil {
		return models.ErrInvalid
	}
	_, err := publishPriceTx(tx, actor, to.ID, PriceInput{TemplateRevision: to.Revision, Rules: rules})
	return err
}
