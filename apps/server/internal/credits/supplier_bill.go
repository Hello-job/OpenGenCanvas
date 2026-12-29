package credits

import (
	"encoding/json"

	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/metering"

	"gorm.io/gorm"
)

// RecordSupplierBillTx preserves provider cost as a separate execution fact.
// Recording it cannot reserve, consume, or release wallet credit.
func RecordSupplierBillTx(tx *gorm.DB, business string, bill *metering.Receipt) error {
	if bill == nil {
		return nil
	}
	c, err := lockedExecution(tx, business)
	if err != nil {
		return err
	}
	if c.Mode == "legacy_exempt" {
		return nil
	}
	data, err := json.Marshal(bill)
	if err != nil {
		return err
	}
	if c.SupplierBillJSON != nil {
		var prior metering.Receipt
		if err := json.Unmarshal([]byte(*c.SupplierBillJSON), &prior); err != nil {
			return err
		}
		if prior == *bill {
			return nil
		}
		if bill.Currency != "CNY" && bill.Currency != "USD" && bill.Currency != "QUOTA" {
			return nil
		}
		value := bill.Amount
		if bill.Currency == "QUOTA" {
			value = bill.Credits
		}
		row := CostEvidence{ChargeID: c.ID, Attempt: c.RouteAttempt + 1,
			ChannelID: executionView(c, true).ChannelModelID,
			Currency:  bill.Currency, Amount: value, Evidence: billEvidence(bill)}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error
	}
	return updateExecution(tx, &c, "supplier_bill_recorded", bill.Source, c.ActorID, "",
		map[string]any{"supplier_bill": string(data)})
}

func billEvidence(b *metering.Receipt) string { return b.Source + " " + b.RequestID + " " + digest(b) }
