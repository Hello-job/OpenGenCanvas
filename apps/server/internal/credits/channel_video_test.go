package credits

import (
	"testing"

	"opengencanvas.local/server/internal/gateway"
)

func TestChannelReferenceCostUsesFrozenDurationAndOwnAction(t *testing.T) {
	duration := int64(2401)
	base := frozenCostTier{Action: "generation", Unit: "request",
		Rates: gateway.SupplierRates{Currency: "CNY", Rate: "1"}}
	video := base
	video.Action = videoReferenceAction
	video.Items = []gateway.PurchaseItem{{Meter: refSeconds, CostRate: "0.5", Currency: "CNY"}}
	sample := QuoteInput{}
	channel := ChannelSnapshot{ReferenceVideoMS: &duration,
		Cost: &ProcurementSnapshot{Tiers: []frozenCostTier{base, video}}}
	meter, err := channel.meter("generation", sample, 0)
	if err != nil || meter == nil {
		t.Fatal(err)
	}
	if cost := meter.estimate(TokenUsage{}); cost == nil || cost.Amount != "2.5" {
		t.Fatal(cost)
	}
	duration = 0
	if meter, err = channel.meter("generation", sample, 0); err != nil || meter != nil {
		t.Fatal("missing duration treated as free", meter, err)
	}
	channel.Cost.Tiers = []frozenCostTier{base}
	meter, err = channel.meter(videoReferenceAction, sample, 0)
	if err != nil || meter == nil {
		t.Fatal(err)
	}
	if cost := meter.estimate(TokenUsage{}); cost == nil || cost.Amount != "1" {
		t.Fatal(cost)
	}
}
