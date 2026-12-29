package credits

import (
	"encoding/json"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
)

// ApplyGatewayMediaReceiptTx is called only after matching the exact request,
// original channel and model against authenticated gateway consumption.
func ApplyGatewayMediaReceiptTx(tx *gorm.DB, business string, attempt int, archived bool,
	bill *metering.Receipt) error {
	if bill == nil || bill.Source != GatewaySettlement || bill.Currency != "QUOTA" ||
		bill.Amount != bill.Credits || gateway.CostValue(bill.Amount) == nil {
		return ErrInvalid
	}
	c, err := lockedExecution(tx, business)
	if err != nil {
		return err
	}
	if c.RouteAttempt+1 != attempt {
		return ErrConflict
	}
	if err := RecordSupplierBillTx(tx, business, bill); err != nil {
		return err
	}
	if c.State != "uncertain" {
		return nil
	}
	var original metering.Receipt
	if c.SupplierBillJSON != nil &&
		(json.Unmarshal([]byte(*c.SupplierBillJSON), &original) != nil || original != *bill) {
		return nil
	}
	if archived && c.UpstreamState == "succeeded" {
		return AdvanceExecutionTx(tx, business, "settled", "media_archived", nil)
	}
	if c.UpstreamState != "failed" || gateway.CostValue(bill.Amount).Sign() != 0 {
		return nil
	}
	var conflicts int64
	if err := tx.Model(&CostEvidence{}).Where("charge_id=? AND attempt=?", c.ID, attempt).
		Where("confirmed OR evidence<>?", billEvidence(bill)).Count(&conflicts).Error; err != nil || conflicts != 0 {
		return err
	}
	return releaseVerifiedFailure(tx, c)
}
