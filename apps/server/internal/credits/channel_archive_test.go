package credits

import "testing"

func TestArchiveDetachesLocalPricingPolicy(t *testing.T) {
	source := copySource{Revision: "same", Sale: &Price{TemplateRevision: "same", Rules: []Rule{
		{GlobalVersion: 27, Rate: "123456", Items: []ChargeItem{{SaleRate: "0.2"}}},
	}}}
	p := portablePrice(source)
	r := p.Rules[0]
	if r.GlobalVersion != 0 || !r.AutoExtras || r.Rate != "123456" || r.Items[0].SaleRate != "0.2" ||
		source.Sale.Rules[0].GlobalVersion != 27 {
		t.Fatal("archive must retain the compiled price without linking a foreign policy")
	}
}
