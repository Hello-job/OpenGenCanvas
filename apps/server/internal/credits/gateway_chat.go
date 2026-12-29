package credits

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"strconv"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/storefront"
)

const GatewaySettlement = metering.QuotaSource

// A sync updates catalog bindings and their immutable budget revisions together.
// The sale uses the gateway receipt and the business conversion terms frozen at admission.
func (s *Service) SyncGateway(ctx context.Context, gateway *newapi.Client, reserve, imageReserve int64) error {
	if gateway == nil || reserve < 0 || reserve > MaxAmount || imageReserve < 0 || imageReserve > MaxAmount ||
		(reserve == 0 && imageReserve == 0) {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082354)).Error; err != nil {
			return err
		}
		directory := s.Models.WithDB(tx)
		client, err := directory.GatewayForSync(ctx, gateway)
		if err != nil || client == nil {
			return err
		}
		catalog, err := client.Models(ctx)
		if err != nil {
			return err
		}
		unit, err := client.QuotaUnit(ctx)
		if err != nil {
			return err
		}
		if reserve > 0 {
			if err := syncGatewayChatPrices(ctx, tx, directory, catalog, reserve, unit); err != nil {
				return err
			}
		}
		if imageReserve > 0 {
			row, err := directory.SyncGatewayImage(ctx, catalog)
			if err != nil || row == nil {
				return err
			}
			return syncGatewayPrice(tx, *row, models.GatewayImageRevision, []string{"generation"}, imageReserve, unit)
		}
		return nil
	})
}

func syncGatewayChatPrices(ctx context.Context, tx *gorm.DB, directory *storefront.Service,
	catalog []newapi.Model, reserve, unit int64,
) error {
	rows, err := directory.SyncGatewayChats(ctx, catalog)
	if err != nil {
		return err
	}
	for _, row := range rows {
		rev := row.ChatCapabilityRevision()
		actions := []string{"inference", "compaction"}
		if err := syncGatewayPrice(tx, row, rev, actions, reserve, unit); err != nil {
			return err
		}
	}
	return nil
}

func syncGatewayPrice(tx *gorm.DB, row models.Published, rev string, actions []string, reserve, unit int64) error {
	rate := strconv.FormatInt(reserve, 10)
	rules := []Rule{}
	for _, action := range actions {
		rules = append(rules, Rule{Action: action, When: map[string]any{}, Unit: "request", Rate: rate,
			Settlement: GatewaySettlement, GatewayQuotaPerUnit: unit})
	}
	var book Book
	err := tx.First(&book, "model_id=?", row.ID).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if row.AdminManaged && book.RevisionID == nil {
		return nil
	}
	if book.RevisionID != nil {
		var p Price
		if err = tx.First(&p, "id=?", *book.RevisionID).Error; err != nil {
			return err
		}
		if err = decodePrice(&p); err != nil {
			return err
		}
		if len(p.Rules) > 0 && p.Rules[0].Settlement != GatewaySettlement {
			return nil
		}
		if len(p.Rules) == 0 || p.Rules[0].Settlement != GatewaySettlement {
			return ErrConflict
		}
		for i := range rules {
			rules[i].GatewayFixedRate = p.Rules[0].GatewayFixedRate
			rules[i].Free = rules[i].GatewayFixedRate == "0"
		}
		// Operator-managed conversion terms must survive subsequent legacy catalog imports.
		if p.Rules[0].GatewayMultiplierBPS != 0 {
			return nil
		}
		if p.TemplateRevision == rev && len(p.Rules) == len(actions) &&
			p.Rules[0].Rate == rate && p.Rules[0].GatewayQuotaPerUnit == unit {
			return nil
		}
	}
	_, err = publishPriceTx(tx, "new-api-sync", row.ID, PriceInput{
		Version: book.Version, TemplateRevision: rev, Rules: rules,
	})
	return err
}

func gatewayDebitRecorded(c *ExecutionCharge) bool {
	var bill metering.Receipt
	return c.SupplierBillJSON != nil && json.Unmarshal([]byte(*c.SupplierBillJSON), &bill) == nil &&
		bill.Source == GatewaySettlement && bill.Credits != "0"
}

func gatewaySale(frozen PriceSnapshot, c *ExecutionCharge) (int64, error) {
	var bill metering.Receipt
	if c.SupplierBillJSON == nil || json.Unmarshal([]byte(*c.SupplierBillJSON), &bill) != nil ||
		bill.Source != GatewaySettlement {
		return 0, ErrPricing
	}
	quota, err := strconv.ParseInt(bill.Credits, 10, 64)
	if err != nil || quota < 0 || !newapi.ValidRequestID(bill.RequestID) {
		return 0, ErrPricing
	}
	if frozen.Price != nil {
		rule := selectPriceRule(*frozen.Price, nil, c.Action)
		if rule != nil && rule.GatewayFixedRate != "" {
			return amount(rule.GatewayFixedRate, false)
		}
	}
	return gatewayAmount(frozen, quota)
}

func gatewayAmount(frozen PriceSnapshot, quota int64) (int64, error) {
	v, err := gatewayValue(frozen, quota)
	if err != nil {
		return 0, err
	}
	return roundedMinorUnits(v)
}
func gatewayValue(frozen PriceSnapshot, quota int64) (*big.Rat, error) {
	if quota < 0 || frozen.GatewayPolicy == nil || frozen.GatewayQuotaPerUnit <= 0 {
		return nil, ErrPricing
	}
	policy, err := convertPolicy(frozen.GatewayPolicy.Policy, nil)
	if err != nil {
		return nil, err
	}
	factor, err := policy.cnyFactor("USD")
	if err != nil {
		return nil, err
	}
	price := big.NewRat(quota, frozen.GatewayQuotaPerUnit)
	if frozen.Price != nil && len(frozen.Price.Rules) > 0 {
		if multiplier := frozen.Price.Rules[0].GatewayMultiplierBPS; multiplier > 0 {
			price.Mul(price, big.NewRat(multiplier, 10000))
		}
	}
	price.Mul(price, factor).Quo(price, policy.credit).Mul(price, big.NewRat(Scale, 1))
	return price, nil
}
