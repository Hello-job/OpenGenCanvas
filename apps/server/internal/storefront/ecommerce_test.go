package storefront

import (
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestEcommerceModelEligibility(t *testing.T) {
	base := models.PublicModel{Kind: "image", CanGenerate: true, MaxImages: 1}
	if !EcommerceModelEligible(base, "product-set") || EcommerceModelEligible(base, "hot-seller-replicate") {
		t.Fatal("reference limits not enforced")
	}
	base.MaxImages, base.MinImages = 2, 2
	if EcommerceModelEligible(base, "product-retouch") || !EcommerceModelEligible(base, "hot-seller-replicate") {
		t.Fatal("required references not enforced")
	}
	base.MinImages, base.MaxVideos = 0, 1
	if EcommerceModelEligible(base, "product-set") {
		t.Fatal("video input model accepted")
	}
	base.MaxVideos, base.CanGenerate = 0, false
	if EcommerceModelEligible(base, "product-set") {
		t.Fatal("disabled model accepted")
	}
}
