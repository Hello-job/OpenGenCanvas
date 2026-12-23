package models

import (
	"testing"
)

func TestVariantPricingAndFixedAvatar(t *testing.T) {
	v := UpstreamVariants{{When: map[string]any{"resolution": "720p"}, UpstreamModel: "hd"}}
	if v.validate(viduAvatarTemplate().PublicModel) == nil {
		t.Fatal("fixed avatar accepted a mapped ID")
	}
	old := Published{TemplateID: DigitalHumanTemplateID, UpstreamVariants: v}
	if _, ok := old.definition(); ok {
		t.Fatal("old fixed mapping remained eligible")
	}
	d := PricingDefinition{variants: v, UpstreamModel: "base"}
	if d.ForParameters(map[string]any{"resolution": "720p"}).UpstreamModel != "hd" ||
		d.ForParameters(nil).UpstreamModel != "base" {
		t.Fatal("pricing model")
	}
}
