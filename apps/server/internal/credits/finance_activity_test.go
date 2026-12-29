package credits

import (
	"testing"

	"opengencanvas.local/server/internal/metering"
)

func TestFinanceUsesEachAttemptOnce(t *testing.T) {
	var r reportCharge
	r.RouteAttempt = 1
	r.PriceSnapshotJSON = `{"valuation":{"policy":{"cnyPerCredit":"1","cnyPerUsd":"7"}}}`
	r.EvidenceJSON = `[{"attempt":1,"channelId":"a","currency":"USD","amount":"0.1"},
 {"attempt":2,"channelId":"b","currency":"CNY","amount":"2"}]`
	var v ExecutionView
	v.ChannelModelID = "b"
	v.SupplierBill = &metering.Receipt{Currency: "USD", Amount: "5"}
	final, prior, err := effectiveCosts(r, v)
	if err != nil || moneyText(final) != "2" || moneyText(prior) != "0.7" {
		t.Fatal(final, prior, err)
	}
	p := purchases{}
	if err = p.addChannel(r, v, ""); err != nil {
		t.Fatal(err)
	}
	rows := p.list()
	if len(rows) != 2 || rows[0].ChannelID != "a" || rows[0].Amount != "0.1" || rows[1].Amount != "2" {
		t.Fatal(rows)
	}
	r.State = "uncertain"
	r.UpstreamState = "failed"
	s := financeSum{}
	s.add(r.ExecutionCharge, v)
	s.addActivity(r, v, final, prior)
	if s.Pending != 1 || s.Failed != 1 || s.Completed != 1 || s.SuccessfulOrders != 0 {
		t.Fatal(s.result())
	}
	r.State = "released"
	s.addActivity(r, v, nil, prior)
	if s.result().VerifiedLossCNY != "0.7" {
		t.Fatal("lost known cost of previous attempt")
	}
}
