package generation

import "testing"

func TestProductToolPlans(t *testing.T) {
	cases := []struct {
		selection ProductSetSelection
		count     int
	}{
		{ProductSetSelection{Tool: "detail-page", Layout: "aplus-web",
			Modules: []string{"hero", "core", "usageScene"}}, 3},
		{ProductSetSelection{Tool: "hot-seller-replicate", Replication: "high"}, 1},
		{ProductSetSelection{Tool: "product-retouch", Optimizations: []string{"gloss", "clarity"}}, 1},
		{ProductSetSelection{Tool: "product-recolor", TargetColor: "#123AbC", Region: "瓶身"}, 1},
	}
	for _, tc := range cases {
		tc.selection.Platform, tc.selection.Language, tc.selection.Mode = "amazon", "en", "custom"
		plan, err := PlanProductSet(ProductSetPlanInput{ProductSet: tc.selection, Prompt: "真实商品"})
		if err != nil || len(plan.Shots) != tc.count || plan.Revision == "" {
			t.Fatalf("%s: %+v %v", tc.selection.Tool, plan, err)
		}
		seen := map[string]bool{}
		for _, shot := range plan.Shots {
			if shot.Prompt == "" || seen[shot.Prompt] {
				t.Fatal("missing distinct task direction")
			}
			seen[shot.Prompt] = true
		}
	}
}

func TestProductToolRejectsInvalidOptions(t *testing.T) {
	cases := []ProductSetSelection{
		{Tool: "unknown"},
		{Tool: "detail-page", Layout: "aplus-web", Modules: []string{"core"}},
		{Tool: "detail-page", Layout: "aplus-web", Modules: []string{"hero", "hero"}},
		{Tool: "detail-page", Layout: "unknown", Modules: []string{"hero"}},
		{Tool: "detail-page", Layout: "aplus-web", Modules: []string{"hero", "unknown"}},
		{Tool: "hot-seller-replicate", Replication: "unknown"},
		{Tool: "product-retouch", Optimizations: []string{"gloss", "gloss"}},
		{Tool: "product-retouch", Optimizations: []string{"unsupported"}},
		{Tool: "product-recolor", TargetColor: "red", Region: "瓶身"},
		{Tool: "product-recolor", TargetColor: "#ff0000", Region: ""},
		{Tool: "product-retouch", Optimizations: []string{"gloss"}, TargetColor: "#ff0000"},
		{Tool: "product-recolor", TargetColor: "#ff0000", Region: "瓶身", White: 1},
	}
	for _, c := range cases {
		c.Platform, c.Language, c.Mode = "amazon", "en", "custom"
		if _, err := PlanProductSet(ProductSetPlanInput{ProductSet: c}); err == nil {
			t.Fatalf("invalid recipe accepted: %+v", c)
		}
	}
}

func TestProductToolReferenceRoles(t *testing.T) {
	product, style := "4a000000-0000-4000-8000-000000000001", "4a000000-0000-4000-8000-000000000002"
	c := ProductSetSelection{Tool: "hot-seller-replicate", ReferenceAssetID: style}
	if err := validateProductReferences(c, []string{product, style}); err != nil {
		t.Fatal(err)
	}
	for _, refs := range [][]string{{product}, {style, product}, {style, style}, {product, product}} {
		if validateProductReferences(c, refs) == nil {
			t.Fatal("invalid reference role accepted", refs)
		}
	}
	for _, tool := range []string{"product-retouch", "product-recolor"} {
		if validateProductReferences(ProductSetSelection{Tool: tool}, []string{product, style}) == nil {
			t.Fatal("multiple source images accepted")
		}
	}
}
