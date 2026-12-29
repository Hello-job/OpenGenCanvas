package credits

import (
	"bytes"
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

func TestProcurementValidationAndPreview(t *testing.T) {
	model := models.PricingDefinition{PublicModel: models.PublicModel{Kind: "image", Revision: "r", MaxImages: 3}}
	tier := gateway.ProcurementTier{Action: "generation", When: map[string]any{}, Unit: "request",
		Cost: gateway.SupplierRates{Currency: "USD", Rate: "0.01"},
		Items: []gateway.PurchaseItem{{Name: "reference", Meter: "reference_images", Included: 1,
			CostRate: "0.02", Currency: "USD"}}}
	p := gateway.Procurement{ProcurementInput: gateway.ProcurementInput{TemplateRevision: "r",
		Tiers: []gateway.ProcurementTier{tier}}}
	if err := p.Validate(model); err != nil {
		t.Fatal(err)
	}
	amount := "1501000"
	trial := PricePreview{Amount: &amount}
	sample := PricePreviewInput{Action: "generation", ReferenceImageCount: 3}
	policy := CostPolicy{CNYPerCredit: "0.1", CNYPerUSD: "7"}
	got, err := previewProcurement(trial, freezeProcurement(p, "r"), sample, policy)
	if err != nil || got.SupplierEstimate == nil || got.SupplierEstimate.Amount != "0.05" ||
		got.Margin == nil || got.Margin.ProfitCNY != "-0.1999" || *got.Amount != "1501000" {
		t.Fatal("independent fees and exact margin", got, err)
	}
	stale, err := previewProcurement(got, freezeProcurement(p, "other"), sample, policy)
	if err != nil || stale.SupplierEstimate != nil || stale.Margin != nil {
		t.Fatal("stale cost reused", stale, err)
	}
	p.Tiers[0].Items[0].Currency = "CNY"
	if p.Validate(model) != models.ErrInvalid {
		t.Fatal("procurement accepted mixed currencies")
	}
	p.TemplateRevision = "old"
	if p.Validate(model) != models.ErrConflict {
		t.Fatal("accepted stale template")
	}
}

func TestFinanceCoverageAndFrozenValuation(t *testing.T) {
	amount := int64(1501000)
	charge := ExecutionCharge{Mode: platform.CreditBillingEnforced, State: "settled", Consumed: &amount}
	policy := &GlobalPolicy{Policy: CostPolicy{CNYPerCredit: "0.1", CNYPerUSD: "7"}}
	view := ExecutionView{SupplierEstimate: &SupplierAmount{Currency: "CNY", Amount: "0.1"},
		SupplierBill: &metering.Receipt{Currency: "USD", Amount: "0.03"}}
	orderMargins(&view, charge, policy)
	var totals financeSum
	totals.add(charge, view)
	r := totals.result()
	if r.EstimatedProfit != "0.0501" || r.ReceiptProfit != "-0.0599" || r.ReceiptCNY != "0.21" ||
		r.Revenue != "1501000" {
		t.Fatal("receipt and estimate conflated", r)
	}
	quota := ExecutionView{SupplierBill: &metering.Receipt{Currency: "QUOTA", Amount: "10000"}}
	orderMargins(&quota, charge, policy)
	totals.add(charge, quota)
	charge.State = "uncertain"
	charge.Amount = &amount
	totals.add(charge, view)
	charge.Mode = platform.CreditBillingShadow
	totals.add(charge, view)
	r = totals.result()
	if r.Settled != 2 || r.Revenue != "3002000" || r.PendingAmount != "1501000" || r.Shadow != 1 ||
		r.Unknown != 1 || r.QuotaReceipts != 1 ||
		r.ReceiptProfit != "" || r.EstimatedProfit != "" ||
		r.PartialReceipt == nil || r.PartialReceipt.Profit != "-0.0599" ||
		r.PartialEstimate == nil || r.PartialEstimate.Orders != 1 || r.UnsettledReceipts != 1 {
		t.Fatal("incomplete coverage presented as complete", r)
	}
}

func TestProcurementUnknownAndZero(t *testing.T) {
	amount := int64(0)
	charge := ExecutionCharge{Mode: platform.CreditBillingEnforced, State: "settled", Consumed: &amount}
	policy := &GlobalPolicy{Policy: CostPolicy{CNYPerCredit: "0.1"}}
	view := ExecutionView{SupplierEstimate: &SupplierAmount{Currency: "CNY", Amount: "0"}}
	orderMargins(&view, charge, nil)
	if view.EstimatedMargin != nil {
		t.Fatal("legacy order borrowed today's exchange rate")
	}
	orderMargins(&view, charge, policy)
	if view.EstimatedMargin == nil || view.EstimatedMargin.ProfitCNY != "0" || view.EstimatedMargin.Percent != "" {
		t.Fatal("zero cost or free sale lost")
	}
}

func TestFrozenProcurementUsesMostSpecificCostWithoutSale(t *testing.T) {
	base := gateway.ProcurementTier{Action: "generation", Unit: "request", When: map[string]any{},
		Cost: gateway.SupplierRates{Currency: "USD", Rate: "0.1"}}
	hd := base
	hd.When = map[string]any{"resolution": "HD"}
	hd.Cost.Rate = "0.3"
	p := gateway.Procurement{ProcurementInput: gateway.ProcurementInput{Version: 4,
		TemplateRevision: "v", Tiers: []gateway.ProcurementTier{hd, base}}}
	raw, err := json.Marshal(freezeProcurement(p, "v"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte(`"free"`)) || bytes.Contains(raw, []byte(`"saleRate"`)) {
		t.Fatal("sale fields in procurement snapshot")
	}
	var cost ProcurementSnapshot
	if err := json.Unmarshal(raw, &cost); err != nil {
		t.Fatal(err)
	}
	channel := ChannelSnapshot{Cost: &cost}
	for resolution, want := range map[string]string{"HD": "0.3", "SD": "0.1"} {
		meter, err := channel.meter("generation", QuoteInput{Parameters: map[string]any{"resolution": resolution}}, 0)
		if err != nil {
			t.Fatal(err)
		}
		result := meter.estimate(TokenUsage{})
		if result == nil || result.Amount != want || result.Currency != "USD" {
			t.Fatal(resolution, result)
		}
	}
}
