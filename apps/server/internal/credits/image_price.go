package credits

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
)

func validReferenceImagePricing(model models.PublicModel, rule Rule) bool {
	if rule.ReferenceImageRate == "" && (rule.Cost == nil || rule.Cost.ReferenceImage == "") {
		return true
	}
	return model.Kind == "image" && model.MaxImages > 0 && rule.Action == "generation" &&
		(rule.ReferenceImageRate == "" || rule.Unit == "request") &&
		(rule.Cost == nil || rule.Cost.ReferenceImage == "" || rule.supplierUnit() == "request")
}

func fixedPriceAmount(rule *Rule, quantity int64, referenceImages int) (int64, error) {
	if rule.Sale != nil {
		return fixedCurrencyAmount(*rule.Sale, quantity, referenceImages)
	}
	raw := rule.Rate
	if rule.GatewayFixedRate != "" {
		raw = rule.GatewayFixedRate
	}
	rate, err := amount(raw, false)
	if err != nil || rate > 0 && quantity > MaxAmount/rate {
		return 0, ErrPricing
	}
	total := rate * quantity
	if rule.ReferenceImageRate == "" || referenceImages == 0 {
		return total, nil
	}
	additional, err := amount(rule.ReferenceImageRate, false)
	if err != nil || additional <= 0 || int64(referenceImages) > (MaxAmount-total)/additional {
		return 0, ErrPricing
	}
	return total + int64(referenceImages)*additional, nil
}

func (q quotePrice) referenceImages(tx *gorm.DB, in QuoteInput) (int, error) {
	ids := in.InputAssetIDs
	if len(ids) == 0 && q.rule.ReferenceImageRate == "" {
		return 0, nil
	}
	if q.media == nil || q.media.Protocol == nil || len(ids) > q.media.Protocol.MaxImages ||
		(q.media.Model.Kind != "image" && q.media.Model.Kind != "video") {
		return 0, ErrInvalid
	}
	if q.media.Model.Kind == "image" && (len(ids) > 4 || q.media.ValidateInput(in.Prompt, len(ids), 0) != nil) {
		return 0, ErrInvalid
	}
	if len(ids) == 0 {
		return 0, nil
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !validID(id) || seen[id] {
			return 0, ErrInvalid
		}
		seen[id] = true
	}
	var count int64
	err := tx.Table("image_assets").Where("scope_id = ? AND id IN ?", in.ScopeID, ids).Count(&count).Error
	if err != nil {
		return 0, err
	}
	if count != int64(len(ids)) {
		return 0, scope.ErrNotFound
	}
	return len(ids), nil
}
