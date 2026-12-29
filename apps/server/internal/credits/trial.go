package credits

import (
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
)

func PublishDraftTrialPriceTx(tx *gorm.DB, actor string, d models.PricingDefinition, rate string) error {
	if !models.AuthorizedDraftTrial(tx.Statement.Context, actor, d.ID) {
		return ErrForbidden
	}
	n, err := amount(rate, false)
	if err != nil {
		return err
	}
	action := "generation"
	if d.Kind == "chat" {
		action = "inference"
	}
	rules := []Rule{{Action: action, Unit: "request", Rate: rate, Free: n == 0, When: map[string]any{}}}
	if err = validateModelPrices(d, rules); err != nil {
		return err
	}
	_, err = publishPriceTx(tx, actor, d.ID, PriceInput{TemplateRevision: d.Revision, Rules: rules})
	return err
}

// TrialBillingTx is available only to the paying administrator. No cross-wallet lookup.
func TrialBillingTx(tx *gorm.DB, actor, business string) (ExecutionView, error) {
	if err := admin(tx, actor); err != nil {
		return ExecutionView{}, err
	}
	var c ExecutionCharge
	if err := tx.Where("actor_id=? AND scope_id=? AND business_id=?", actor, scope.PersonalID(actor), business).
		Take(&c).Error; err != nil {
		return ExecutionView{}, err
	}
	return executionView(c, true), nil
}
