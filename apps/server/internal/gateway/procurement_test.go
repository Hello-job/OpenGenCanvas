package gateway

import (
	"testing"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

func TestProcurementScopeAndMeter(t *testing.T) {
	video := models.PricingDefinition{PublicModel: models.PublicModel{Revision: "v1",
		Kind: "video", MaxVideos: 1, Fields: []models.Field{
			{Key: "duration", Kind: "choices", Options: []models.Option{{Value: float64(5)}, {Value: float64(10)}}},
			{Key: "resolution", Kind: "choices", Options: []models.Option{{Value: "HD"}}},
		}}}
	tier := ProcurementTier{Action: "generation", When: map[string]any{}, Unit: "second",
		Cost: SupplierRates{Currency: "USD", Rate: "0.12"}}
	scoped := tier
	scoped.When = map[string]any{"resolution": "HD"}
	seconds := tier
	seconds.When = map[string]any{"duration": float64(5)}
	formula := ProcurementTier{Action: "video_reference", When: map[string]any{},
		Unit: "expression", Cost: SupplierRates{Currency: "USD"},
		Program: &metering.Program{Plugin: "request", Formula: "duration * 0.1 + reference_seconds * 0.05"}}
	invalid := formula
	invalid.Program = &metering.Program{Plugin: "request", Formula: "duration", Hold: "duration"}
	tokens := tier
	tokens.Unit = "token"
	tokens.Cost = SupplierRates{Currency: "USD", Input: "1", Output: "2"}
	for _, tc := range []struct {
		name  string
		tiers []ProcurementTier
		want  error
	}{
		{"unknown cost", []ProcurementTier{}, nil},
		{"absent tiers", nil, models.ErrInvalid},
		{"more specific tier and separate action", []ProcurementTier{tier, scoped, formula}, nil},
		{"ambiguous conditions", []ProcurementTier{scoped, seconds}, models.ErrInvalid},
		{"duplicate tier", []ProcurementTier{tier, tier}, models.ErrInvalid},
		{"unsupported token meter", []ProcurementTier{tokens}, models.ErrInvalid},
		{"wallet hold in cost", []ProcurementTier{invalid}, ErrProgram},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Procurement{ProcurementInput: ProcurementInput{TemplateRevision: video.Revision, Tiers: tc.tiers}}
			if err := p.Validate(video); err != tc.want {
				t.Fatalf("got %v, want %v", err, tc.want)
			}
		})
	}
}
