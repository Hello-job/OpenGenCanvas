package credits

import (
	"errors"
	"math/big"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
)

// RecordRejectedAttemptReceiptTx only writes procurement evidence.
func RecordRejectedAttemptReceiptTx(tx *gorm.DB, actor string, a models.RouteAttempt, bill *metering.Receipt) error {
	if bill == nil || bill.RequestID != a.UpstreamRequestID || !isRejectedReceipt(bill) {
		return ErrInvalid
	}
	if err := admin(tx, actor); err != nil {
		return err
	}
	c, err := lockedExecution(tx, a.BusinessID)
	if err != nil {
		return err
	}
	if c.RouteAttempt+1 < a.Attempt {
		return ErrConflict
	}
	if err := verifyPriorAttempt(tx, a); err != nil {
		return err
	}
	if bill.Source == GatewaySettlement {
		var duplicate bool
		err := tx.Raw(`SELECT EXISTS(SELECT FROM image_tasks WHERE connection_id=? AND new_api_receipts
 AND (gateway_request_id=? OR (gateway_request_id='' AND upstream_task_id=?)))`,
			a.ConnectionID, bill.RequestID, bill.RequestID).Scan(&duplicate).Error
		if err != nil {
			return err
		}
		if duplicate {
			return ErrConflict
		}
	}
	line := CostEvidence{ChargeID: c.ID, Attempt: a.Attempt, ChannelID: a.ChannelModelID,
		Currency: bill.Currency, Amount: bill.Amount, Evidence: billEvidence(bill), ActorID: actor, Confirmed: true}
	var previous CostEvidence
	err = tx.Where("charge_id=? AND attempt=? AND confirmed", c.ID, a.Attempt).
		Order("id DESC").Take(&previous).Error
	if err == nil {
		old, newValue := gateway.CostValue(previous.Amount), gateway.CostValue(bill.Amount)
		if previous.Currency == bill.Currency && equalCost(old, newValue) {
			return nil
		}
		line.Confirmed = false
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&line).Error
}

func isRejectedReceipt(b *metering.Receipt) bool {
	if gateway.CostValue(b.Amount) == nil {
		return false
	}
	switch b.Source {
	case GatewaySettlement:
		return b.Currency == "QUOTA" && b.Amount == b.Credits && newapi.ValidRequestID(b.RequestID)
	case "apimart_request_log":
		return b.Currency == "USD" && apimart.ValidChargeID(b.RequestID)
	default:
		return false
	}
}

func equalCost(a, b *big.Rat) bool { return a != nil && b != nil && a.Cmp(b) == 0 }

func verifyPriorAttempt(tx *gorm.DB, a models.RouteAttempt) error {
	var tied int64
	err := tx.Model(&models.RouteAttempt{}).
		Where("connection_id=? AND upstream_request_id=?", a.ConnectionID, a.UpstreamRequestID).
		Count(&tied).Error
	if err != nil {
		return err
	}
	if tied != 1 {
		return ErrConflict
	}
	var eligible int64
	err = tx.Model(&a).Where("business_id=? AND attempt=? AND connection_id=? AND upstream_request_id=?",
		a.BusinessID, a.Attempt, a.ConnectionID, a.UpstreamRequestID).
		Where("status='rejected' AND encrypted_receipt_route IS NOT NULL").Count(&eligible).Error
	if err != nil {
		return err
	}
	if eligible != 1 {
		return ErrConflict
	}
	return nil
}
