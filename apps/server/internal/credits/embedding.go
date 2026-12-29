package credits

import (
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/storefront"
)

func ValidEmbeddingCost(currency, rate string) bool {
	return (currency == "CNY" || currency == "USD") && (rate == "" || gateway.CostValue(rate) != nil)
}

// The platform funds embeddings. The connection is not a published chat model.
// Check the initiating user's channel grant even though there is no wallet debit.
func EmbeddingPriceTx(tx *gorm.DB, actor, connection, model, currency, rate string) (*PriceSnapshot, error) {
	if err := sales.Lock(tx, false); err != nil {
		return nil, err
	}
	g, err := sales.ForUser(tx, actor)
	if err != nil {
		return nil, err
	}
	if !validID(connection) || !g.Allows(connection) {
		return nil, ErrForbidden
	}
	var name string
	if err = tx.Table("provider_connections").Select("name").Where("id=?", connection).Scan(&name).Error; err != nil {
		return nil, err
	}
	valuation, err := readGlobalPolicy(tx, "SHARE")
	if err != nil {
		return nil, err
	}
	f := &PriceSnapshot{Status: "unpriced", Reason: "platform_embedding", Sales: terms(g, ""), Valuation: &valuation,
		Direct: &storefront.RouteSelection{ChannelModelID: connection, ChannelName: name, UpstreamModel: model}}
	if rate != "" {
		if !ValidEmbeddingCost(currency, rate) {
			return nil, ErrInvalid
		}
		f.Supplier = &SupplierMeter{Unit: "token", Rates: gateway.SupplierRates{Currency: currency,
			Input: rate, Output: "0"}}
	}
	return f, nil
}
