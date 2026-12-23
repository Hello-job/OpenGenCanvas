package credits

import "testing"

func TestReplacementWithinApproval(t *testing.T) {
	before := Rule{Unit: "request", Rate: "5000000"}
	approved := int64(2500000)
	c := ExecutionCharge{Action: "generation", Amount: &approved, Kind: "image"}
	for _, tc := range []struct {
		rate string
		want int64
		deny bool
	}{
		{"3000000", 1500000, false}, {"6000000", 0, true}, {"1", 1, false},
	} {
		frozen := PriceSnapshot{Price: &Price{Rules: []Rule{before}}, Sales: &SalesTerms{MultiplierBPS: 5000}}
		next := PriceSnapshot{Price: &Price{Rules: []Rule{{Unit: "request", Rate: tc.rate}}},
			Channel: &ChannelSnapshot{}}
		n, err := replacementPrice(c, &frozen, next, QuoteInput{}, 0)
		if tc.deny {
			if err != ErrPricing {
				t.Fatal("accepted increase", n, err)
			}
			continue
		}
		if err != nil || n == nil || *n != tc.want || frozen.Price != next.Price {
			t.Fatal("incorrect discounted replacement", n, err)
		}
	}
}
func TestReplacementComparesCachedTokens(t *testing.T) {
	high := "11"
	a := Rule{Unit: "token", Tokens: &TokenRates{Input: "10", Output: "30"}}
	b := Rule{Unit: "token", Tokens: &TokenRates{Input: "8", Output: "20", CachedInput: &high}}
	if cheaperTokens(PriceSnapshot{}, PriceSnapshot{}, &a, &b) {
		t.Fatal("higher cache price accepted")
	}
	b.Tokens.CachedInput = nil
	if !cheaperTokens(PriceSnapshot{}, PriceSnapshot{}, &a, &b) {
		t.Fatal("lower token tariff rejected")
	}
}
